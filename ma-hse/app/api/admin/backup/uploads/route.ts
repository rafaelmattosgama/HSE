import { ok } from "@/lib/api";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_UPLOAD_PART_BYTES } from "@/lib/backup/constants";
import { backupErrorResponse } from "@/lib/backup/route-helpers";
import { createUploadSession } from "@/lib/backup/upload-sessions";

export async function POST() {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  try {
    const session = await createUploadSession(auth.session.user.id);
    await writeAuditLog({
      entityType: "SYSTEM_BACKUP",
      entityId: session.uploadId,
      action: "BACKUP_UPLOAD_STARTED",
      actorUserId: auth.session.user.id,
      diff: buildDiff(null, { uploadId: session.uploadId }),
    });
    return ok({ uploadId: session.uploadId, partSize: BACKUP_UPLOAD_PART_BYTES }, { status: 201 });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
