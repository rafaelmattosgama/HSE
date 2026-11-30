import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { BackupError } from "@/lib/backup/errors";

export const BACKUP_MAGIC = Buffer.from("MXBK", "ascii");
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_IV_BYTES = 12;
export const BACKUP_HEADER_BYTES = BACKUP_MAGIC.length + 1 + BACKUP_SALT_BYTES + BACKUP_IV_BYTES;
export const BACKUP_TAG_BYTES = 16;

export const backupSummarySchema = z.object({
  formatVersion: z.literal(1),
  appVersion: z.string().nullable(),
  sourceEnvironment: z.enum(["production", "development"]),
  createdAt: z.string(),
  createdByEmail: z.string().nullable(),
  migrations: z.array(z.string()),
  counts: z.record(z.string(), z.number().int().nonnegative()),
  objectCount: z.number().int().nonnegative(),
  objectBytes: z.number().int().nonnegative(),
});
export type BackupSummary = z.infer<typeof backupSummarySchema>;

export const backupObjectEntrySchema = z.object({
  index: z.number().int().nonnegative(),
  key: z.string().min(1),
  size: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  contentType: z.string().nullable(),
});
export const backupObjectListSchema = z.array(backupObjectEntrySchema);
export type BackupObjectEntry = z.infer<typeof backupObjectEntrySchema>;

export function backupFileName(environment: string, createdAt: Date, prefix = "maxsafety-backup") {
  const stamp = createdAt.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  return `${prefix}-${environment}-${stamp}.mxbk`;
}

export function findUnknownMigrations(backupMigrations: string[], appMigrations: string[]) {
  const known = new Set(appMigrations);
  return backupMigrations.filter((name) => !known.has(name));
}

export function assertBackupCompatible(backupMigrations: string[], appMigrations: string[]) {
  const unknown = findUnknownMigrations(backupMigrations, appMigrations);
  if (unknown.length > 0) {
    throw new BackupError(
      "BACKUP_NEWER_THAN_APP",
      `O backup foi criado numa versão mais recente da plataforma (${unknown.length} migração(ões) desconhecida(s), ex.: ${unknown[0]}). Atualize a aplicação antes de repor.`,
    );
  }
}

// turbopackIgnore: a runtime path; without it Turbopack traces the whole project into the server bundle.
export async function listAppMigrations(migrationsDir = path.join(/*turbopackIgnore: true*/ process.cwd(), "prisma", "migrations")) {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const names: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const hasSql = await stat(path.join(migrationsDir, entry.name, "migration.sql")).then(() => true, () => false);
    if (hasSql) names.push(entry.name);
  }
  return names.sort();
}
