import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Job } from "bullmq";
import { resetQueuesAfterRestore } from "@/jobs/reset-queues";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import type { SystemBackupJobData, SystemBackupJobResult } from "@/lib/backup/backup-jobs";
import {
  BACKUP_KEYS,
  deleteBackupObject,
  deleteExpiredBackupObjects,
  downloadBackupObjectToFile,
  ensureBackupBucket,
  uploadFileToBackupBucket,
} from "@/lib/backup/backup-storage";
import { BackupError } from "@/lib/backup/errors";
import { createBackupFile, type BackupProgress } from "@/lib/backup/export-service";
import { backupFileName } from "@/lib/backup/format";
import { openBackupSecret } from "@/lib/backup/job-secret";
import { refreshMaintenance } from "@/lib/backup/maintenance";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";
import { deleteUploadSession } from "@/lib/backup/upload-sessions";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

const MAINTENANCE_REFRESH_MS = 60_000;
// After this, the flag is left to expire (2 h TTL): a hung restore cannot keep the platform blocked forever.
const MAINTENANCE_REFRESH_LIMIT_MS = 3 * 60 * 60 * 1000;

async function run(job: Job<SystemBackupJobData, SystemBackupJobResult>, password: string): Promise<SystemBackupJobResult> {
  const workDir = await mkdtemp(path.join(env.BACKUP_TMP_DIR ?? os.tmpdir(), "mxbk-"));
  const onProgress = (progress: BackupProgress) => { void job.updateProgress(progress).catch(() => undefined); };
  let maintenanceTimer: ReturnType<typeof setInterval> | null = null;
  try {
    await ensureBackupBucket();
    await deleteExpiredBackupObjects();
    const jobId = String(job.id);

    if (job.data.kind === "export") {
      const { filePath, summary, size } = await createBackupFile({ password, actorEmail: job.data.actorEmail, workDir, onProgress });
      onProgress({ phase: "uploading" });
      await uploadFileToBackupBucket(BACKUP_KEYS.export(jobId), filePath);
      await writeAuditLog({
        entityType: "SYSTEM_BACKUP",
        entityId: jobId,
        action: "BACKUP_CREATED",
        actorUserId: job.data.actorUserId,
        diff: buildDiff(null, { size, counts: summary.counts, sourceEnvironment: summary.sourceEnvironment }),
      });
      return { kind: "export", fileName: backupFileName(summary.sourceEnvironment, new Date(summary.createdAt)), size };
    }

    const { uploadId } = job.data;
    const refreshUntil = Date.now() + MAINTENANCE_REFRESH_LIMIT_MS;
    const encryptedFilePath = path.join(workDir, "upload.mxbk");
    onProgress({ phase: "verifying" });
    await downloadBackupObjectToFile(BACKUP_KEYS.upload(uploadId), encryptedFilePath);
    // Keeps the maintenance flag alive during long phases that emit no progress events, for at most 3 h.
    const keepMaintenance = () => {
      if (Date.now() >= refreshUntil) {
        if (maintenanceTimer) {
          clearInterval(maintenanceTimer);
          maintenanceTimer = null;
          logger.warn({ jobId }, "backup_restore_maintenance_refresh_stopped");
        }
        return;
      }
      void refreshMaintenance().catch(() => undefined);
    };
    maintenanceTimer = setInterval(keepMaintenance, MAINTENANCE_REFRESH_MS);
    const result = await restoreFromBackupFile({
      encryptedFilePath,
      password,
      actorUserId: job.data.actorUserId,
      actorEmail: job.data.actorEmail,
      jobId,
      workDir: path.join(workDir, "restore"),
      onProgress: (progress) => {
        onProgress(progress);
        keepMaintenance();
      },
      resetQueues: resetQueuesAfterRestore,
    });
    await deleteBackupObject(BACKUP_KEYS.upload(uploadId)).catch((error) => logger.warn({ err: error, uploadId }, "backup_upload_object_cleanup_failed"));
    await deleteUploadSession(uploadId).catch((error) => logger.warn({ err: error, uploadId }, "backup_upload_session_cleanup_failed"));
    return {
      kind: "restore",
      backupCreatedAt: result.summary.createdAt,
      sourceEnvironment: result.summary.sourceEnvironment,
      preRestoreSize: result.preRestoreSize,
    };
  } finally {
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    // createBackupFile leaves database.dump / a partial .mxbk behind on failure.
    await rm(workDir, { recursive: true, force: true }).catch((error) => logger.warn({ err: error, workDir }, "backup_workdir_cleanup_failed"));
  }
}

function unavailable() {
  const error = new BackupError("BACKUP_PASSWORD_UNAVAILABLE", "A palavra-passe do backup já não está disponível. Inicie a operação de novo.");
  // Same "<CODE>: <message>" shape as other backup failures (see describeBackupJob).
  return new Error(`${error.code}: ${error.message}`);
}

export async function handleSystemBackup(job: Job<SystemBackupJobData, SystemBackupJobResult>): Promise<SystemBackupJobResult> {
  const sealed = job.data.sealedPassword;
  if (!sealed) throw unavailable();
  let password: string | null = null;
  let cleared = false;
  try {
    password = openBackupSecret(sealed);
  } catch {
    password = null;
  } finally {
    // Single use: clear the seal even when opening it failed (one retry).
    for (let attempt = 0; attempt < 2 && !cleared; attempt += 1) {
      cleared = await job.updateData({ ...job.data, sealedPassword: null }).then(() => true, (error) => {
        logger.warn({ err: error, attempt }, "backup_seal_clear_failed");
        return false;
      });
    }
  }
  if (password === null || !cleared) throw unavailable();
  try {
    return await run(job, password);
  } catch (error) {
    // The code prefix lets the page show a translated message (see describeBackupJob).
    if (error instanceof BackupError) throw new Error(`${error.code}: ${error.message}`);
    throw error;
  }
}
