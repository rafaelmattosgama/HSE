import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { writeBackupArchive } from "@/lib/backup/archive";
import { listAttachmentObjects, openAttachmentObject } from "@/lib/backup/backup-storage";
import { encryptStreamToFile } from "@/lib/backup/crypto";
import type { BackupSummary } from "@/lib/backup/format";
import { dumpDatabase } from "@/lib/backup/pg-tools";
import { env } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export type BackupPhase =
  | "database"
  | "attachments"
  | "encrypting"
  | "uploading"
  | "verifying"
  | "pre-restore"
  | "restoring-database"
  | "migrating"
  | "swapping"
  | "restoring-attachments"
  | "cleanup";

export type BackupProgress = { phase: BackupPhase; done?: number; total?: number };

async function readAppliedMigrations() {
  const rows = await prisma.$queryRaw<Array<{ migration_name: string }>>`
    select migration_name from "_prisma_migrations"
    where finished_at is not null and rolled_back_at is null
    order by migration_name`;
  return rows.map((row) => row.migration_name);
}

async function readCounts() {
  const [plants, users, communications, actions, sewos] = await Promise.all([
    prisma.plant.count(),
    prisma.user.count(),
    prisma.communication.count(),
    prisma.action.count(),
    prisma.sEWO.count(),
  ]);
  return { plants, users, communications, actions, sewos };
}

/** Builds an encrypted .mxbk in `workDir` (the caller uploads it and deletes `workDir`). */
export async function createBackupFile(input: {
  password: string;
  actorEmail: string | null;
  workDir: string;
  onProgress?: (progress: BackupProgress) => void;
}) {
  await mkdir(input.workDir, { recursive: true });
  const dumpPath = path.join(input.workDir, "database.dump");
  const filePath = path.join(input.workDir, "backup.mxbk");
  const createdAt = new Date();

  input.onProgress?.({ phase: "database" });
  await dumpDatabase(dumpPath);
  const [migrations, counts, objects] = await Promise.all([readAppliedMigrations(), readCounts(), listAttachmentObjects()]);

  const summary: BackupSummary = {
    formatVersion: 1,
    appVersion: env.DEPLOY_VERSION ?? null,
    sourceEnvironment: env.APP_ENV,
    createdAt: createdAt.toISOString(),
    createdByEmail: input.actorEmail,
    migrations,
    counts: { ...counts, attachments: objects.length },
    objectCount: objects.length,
    objectBytes: objects.reduce((total, object) => total + object.size, 0),
  };

  input.onProgress?.({ phase: "attachments", done: 0, total: objects.length });
  const archive = writeBackupArchive({
    summary,
    databaseDumpPath: dumpPath,
    objects,
    openObject: openAttachmentObject,
    onObject: (done, total) => input.onProgress?.({ phase: "attachments", done, total }),
  });
  input.onProgress?.({ phase: "encrypting" });
  try {
    await encryptStreamToFile(archive, filePath, input.password);
  } catch (error) {
    archive.destroy();
    throw error;
  }
  await rm(dumpPath, { force: true });
  const { size } = await stat(filePath);
  return { filePath, summary, size };
}
