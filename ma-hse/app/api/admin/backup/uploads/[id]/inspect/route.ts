import { Readable } from "node:stream";
import { fail, ok } from "@/lib/api";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { readBackupSummary } from "@/lib/backup/archive";
import { BACKUP_KEYS, readBackupObjectPrefix } from "@/lib/backup/backup-storage";
import { BACKUP_INSPECT_PREFIX_BYTES } from "@/lib/backup/constants";
import { decryptBackupPrefix } from "@/lib/backup/crypto";
import { BackupError } from "@/lib/backup/errors";
import { BACKUP_HEADER_BYTES, findUnknownMigrations, listAppMigrations } from "@/lib/backup/format";
import { backupErrorResponse, enforceBackupPasswordRateLimit, notFoundResponse, UPLOAD_ID_PATTERN } from "@/lib/backup/route-helpers";
import { getUploadSession } from "@/lib/backup/upload-sessions";
import { env } from "@/lib/env";
import { parseBody } from "@/lib/http";
import { backupInspectInput } from "@/lib/validation/dtos";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!UPLOAD_ID_PATTERN.test(id)) return notFoundResponse();
  const parsed = await parseBody(request, backupInspectInput);
  if ("error" in parsed) return parsed.error;
  try {
    await enforceBackupPasswordRateLimit(auth.session.user.id);
    const session = await getUploadSession(id, auth.session.user.id);
    if (!session.completed) return fail("BACKUP_UPLOAD_INCOMPLETE", "O envio do ficheiro ainda não terminou.", 409);
    const prefix = await readBackupObjectPrefix(BACKUP_KEYS.upload(id), BACKUP_HEADER_BYTES + BACKUP_INSPECT_PREFIX_BYTES);
    const plain = await decryptBackupPrefix(prefix, parsed.data.password);
    const summary = await readBackupSummary(Readable.from([plain])).catch((error: unknown) => {
      if (error instanceof BackupError && error.code !== "BACKUP_INVALID_FORMAT") throw error;
      throw new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada ou ficheiro de backup danificado.");
    });
    const unknown = findUnknownMigrations(summary.migrations, await listAppMigrations());
    const { migrations, ...visible } = summary;
    await writeAuditLog({
      entityType: "SYSTEM_BACKUP",
      entityId: id,
      action: "BACKUP_INSPECTED",
      actorUserId: auth.session.user.id,
      diff: buildDiff(null, { sourceEnvironment: summary.sourceEnvironment, unknownMigrations: unknown.length }),
    });
    return ok({
      summary: { ...visible, migrationCount: migrations.length },
      unknownMigrations: unknown.length,
      currentEnvironment: env.APP_ENV,
    });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
