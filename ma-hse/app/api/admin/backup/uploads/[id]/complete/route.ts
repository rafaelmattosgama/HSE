import { ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_KEYS, completeBackupUpload, headBackupObject } from "@/lib/backup/backup-storage";
import { backupErrorResponse, notFoundResponse, UPLOAD_ID_PATTERN } from "@/lib/backup/route-helpers";
import { getUploadSession, markUploadCompleted } from "@/lib/backup/upload-sessions";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!UPLOAD_ID_PATTERN.test(id)) return notFoundResponse();
  try {
    const session = await getUploadSession(id, auth.session.user.id);
    if (!session.completed) {
      await completeBackupUpload(BACKUP_KEYS.upload(id), session.s3UploadId);
      await markUploadCompleted(session);
    }
    const head = await headBackupObject(BACKUP_KEYS.upload(id));
    return ok({ size: head?.size ?? 0 });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
