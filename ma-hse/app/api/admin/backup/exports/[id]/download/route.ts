import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { getBackupJob } from "@/lib/backup/backup-jobs";
import { BACKUP_KEYS, getBackupObjectStream } from "@/lib/backup/backup-storage";
import { BACKUP_ID_PATTERN, backupErrorResponse, notFoundResponse, streamDownload } from "@/lib/backup/route-helpers";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!BACKUP_ID_PATTERN.test(id)) return notFoundResponse();
  try {
    const job = await getBackupJob(id);
    const result = job?.returnvalue;
    const fileName = result && result.kind === "export" ? result.fileName : `maxsafety-backup-${id}.mxbk`;
    const { body, size } = await getBackupObjectStream(BACKUP_KEYS.export(id));
    try {
      await writeAuditLog({
        entityType: "SYSTEM_BACKUP",
        entityId: id,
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
