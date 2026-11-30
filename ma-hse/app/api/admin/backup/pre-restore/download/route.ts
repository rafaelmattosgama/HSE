import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_KEYS, getBackupObjectStream, headBackupObject } from "@/lib/backup/backup-storage";
import { backupFileName } from "@/lib/backup/format";
import { backupErrorResponse, notFoundResponse, streamDownload } from "@/lib/backup/route-helpers";
import { env } from "@/lib/env";

export async function GET() {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  try {
    const head = await headBackupObject(BACKUP_KEYS.preRestore);
    if (!head) return notFoundResponse();
    const fileName = backupFileName(env.APP_ENV, head.lastModified ?? new Date(), "maxsafety-pre-restore");
    const { body, size } = await getBackupObjectStream(BACKUP_KEYS.preRestore);
    try {
      await writeAuditLog({
        entityType: "SYSTEM_BACKUP",
        entityId: "pre-restore",
        action: "BACKUP_DOWNLOADED",
        actorUserId: auth.session.user.id,
        diff: buildDiff(null, { fileName }),
      });
    } catch (auditError) {
      body.destroy();
      throw auditError;
    }
    return streamDownload(body, fileName, size);
  } catch (error) {
    return backupErrorResponse(error);
  }
}
