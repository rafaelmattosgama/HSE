import { rm } from "node:fs/promises";
import path from "node:path";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { extractBackupArchive, type ExtractedBackup } from "@/lib/backup/archive";
import {
  BACKUP_KEYS,
  deleteAttachmentObjects,
  listAttachmentObjects,
  putAttachmentObject,
  uploadFileToBackupBucket,
} from "@/lib/backup/backup-storage";
import { openDecryptStream } from "@/lib/backup/crypto";
import { BackupError } from "@/lib/backup/errors";
import { createBackupFile, type BackupProgress } from "@/lib/backup/export-service";
import { assertBackupCompatible, listAppMigrations, type BackupSummary } from "@/lib/backup/format";
import { startMaintenance, stopMaintenance } from "@/lib/backup/maintenance";
import {
  createDatabaseLike,
  databaseUrlFor,
  dropDatabaseIfExists,
  parseDatabaseUrl,
  restoreDumpInto,
  runMigrateDeploy,
  swapDatabases,
} from "@/lib/backup/pg-tools";
import { disableOutboundEmail, enableOutboundEmail, invalidateAllSessions } from "@/lib/backup/platform-flags";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

function isSystemError(error: unknown) {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === "string" && /^E[A-Z]+$/.test(code);
}

/** Decrypts + extracts to `targetDir`; resolves only after the GCM tag and every checksum are verified. */
export async function decryptAndExtractBackup(
  encryptedFilePath: string,
  password: string,
  targetDir: string,
  onProgress?: (progress: BackupProgress) => void,
): Promise<ExtractedBackup> {
  const { stream, verified } = await openDecryptStream(encryptedFilePath, password);
  try {
    // extractBackupArchive can wait forever on a stream that already failed (e.g. GCM tag mismatch before its
    // error listener is attached), so a rejection of `verified` must end the wait.
    const failFast = verified.then(() => new Promise<never>(() => undefined));
    const extracted = await Promise.race([
      extractBackupArchive({ stream, targetDir, onObject: (done) => onProgress?.({ phase: "verifying", done }) }),
      failFast,
    ]);
    await verified;
    return extracted;
  } catch (error) {
    stream.destroy();
    await verified.catch(() => undefined);
    if (isSystemError(error)) throw error;
    if (error instanceof BackupError && error.code !== "BACKUP_INVALID_FORMAT") throw error;
    // A wrong password yields random bytes, which surface as tar/format errors.
    throw new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada ou ficheiro de backup danificado.");
  }
}

export async function restoreFromBackupFile(input: {
  encryptedFilePath: string;
  password: string;
  actorUserId: string;
  actorEmail: string | null;
  jobId: string;
  workDir: string;
  onProgress?: (progress: BackupProgress) => void;
  resetQueues: () => Promise<void>;
}): Promise<{ summary: BackupSummary; preRestoreSize: number }> {
  const progress = input.onProgress ?? (() => undefined);

  progress({ phase: "verifying" });
  const extracted = await decryptAndExtractBackup(input.encryptedFilePath, input.password, path.join(input.workDir, "extract"), progress);
  assertBackupCompatible(extracted.summary.migrations, await listAppMigrations());

  progress({ phase: "pre-restore" });
  const preRestore = await createBackupFile({ password: input.password, actorEmail: input.actorEmail, workDir: path.join(input.workDir, "pre-restore") });
  await uploadFileToBackupBucket(BACKUP_KEYS.preRestore, preRestore.filePath);
  await rm(preRestore.filePath, { force: true });

  const live = parseDatabaseUrl(env.DATABASE_URL).database;
  const restored = `${live}_restore`;
  const previous = `${live}_prev`;

  await startMaintenance({ jobId: input.jobId, actorUserId: input.actorUserId, startedAt: new Date().toISOString() });
  try {
    progress({ phase: "restoring-database" });
    await dropDatabaseIfExists(restored);
    try {
      await createDatabaseLike(restored, live);
      await restoreDumpInto(extracted.databaseDumpPath, restored);
      progress({ phase: "migrating" });
      await runMigrateDeploy(databaseUrlFor(env.DATABASE_URL, restored));
    } catch (error) {
      await dropDatabaseIfExists(restored).catch((dropError: unknown) =>
        logger.warn({ err: dropError, database: restored, jobId: input.jobId }, "backup_restore_drop_failed"),
      );
      throw error;
    }

    progress({ phase: "swapping" });
    await prisma.$disconnect();
    await swapDatabases({ live, restored, previous });

    // From here the live database holds the backup's users: sessions are invalidated even if a step fails.
    let postSwapFailed = false;
    try {
      if (env.APP_ENV === "production") await enableOutboundEmail();
      else await disableOutboundEmail("restore");

      const total = extracted.objects.length;
      progress({ phase: "restoring-attachments", done: 0, total });
      for (const [position, object] of extracted.objects.entries()) {
        await putAttachmentObject(object.key, extracted.objectPath(object.index), object.contentType);
        progress({ phase: "restoring-attachments", done: position + 1, total });
      }
      const keep = new Set(extracted.objects.map((object) => object.key));
      const extraKeys = (await listAttachmentObjects()).map((object) => object.key).filter((key) => !keep.has(key));
      if (extraKeys.length > 0) await deleteAttachmentObjects(extraKeys);

      progress({ phase: "cleanup" });
      await input.resetQueues();
      const actor = await prisma.user.findUnique({ where: { id: input.actorUserId }, select: { id: true } });
      await writeAuditLog({
        entityType: "SYSTEM_BACKUP",
        entityId: input.jobId,
        action: "BACKUP_RESTORED",
        actorUserId: actor ? input.actorUserId : null,
        diff: buildDiff(null, {
          actorEmail: input.actorEmail,
          backupCreatedAt: extracted.summary.createdAt,
          sourceEnvironment: extracted.summary.sourceEnvironment,
          counts: extracted.summary.counts,
        }),
      });
      logger.info({ jobId: input.jobId, backupCreatedAt: extracted.summary.createdAt }, "backup_restored");
    } catch (error) {
      postSwapFailed = true;
      throw error;
    } finally {
      if (postSwapFailed) {
        // Must not replace the original error.
        await invalidateAllSessions().catch((invalidateError: unknown) =>
          logger.error({ err: invalidateError, jobId: input.jobId }, "backup_restore_invalidate_sessions_failed"),
        );
      } else {
        await invalidateAllSessions();
      }
    }
    return { summary: extracted.summary, preRestoreSize: preRestore.size };
  } finally {
    await stopMaintenance().catch((error: unknown) => logger.error({ err: error }, "backup_maintenance_stop_failed"));
  }
}
