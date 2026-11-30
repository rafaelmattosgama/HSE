import { compare } from "bcryptjs";
import { fail, ok } from "@/lib/api";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { enqueueBackupJob } from "@/lib/backup/backup-jobs";
import { RESTORE_CONFIRMATION_TEXT } from "@/lib/backup/constants";
import { BackupError } from "@/lib/backup/errors";
import { backupErrorResponse, enforceBackupPasswordRateLimit } from "@/lib/backup/route-helpers";
import { getUploadSession } from "@/lib/backup/upload-sessions";
import { parseBody } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { backupRestoreInput } from "@/lib/validation/dtos";

export async function POST(request: Request) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const parsed = await parseBody(request, backupRestoreInput);
  if ("error" in parsed) return parsed.error;
  const userId = auth.session.user.id;
  try {
    await enforceBackupPasswordRateLimit(userId);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    const loginOk = Boolean(user?.passwordHash) && await compare(parsed.data.loginPassword, user?.passwordHash ?? "");
    if (parsed.data.confirmation !== RESTORE_CONFIRMATION_TEXT || !loginOk) {
      throw new BackupError("RESTORE_CONFIRMATION_FAILED", "Palavra-passe de login errada ou confirmação incorreta.");
    }
    const session = await getUploadSession(parsed.data.uploadId, userId);
    if (!session.completed) return fail("BACKUP_UPLOAD_INCOMPLETE", "O envio do ficheiro ainda não terminou.", 409);
    await writeAuditLog({
      entityType: "SYSTEM_BACKUP",
      entityId: parsed.data.uploadId,
      action: "BACKUP_RESTORE_REQUESTED",
      actorUserId: userId,
      diff: buildDiff(null, { uploadId: parsed.data.uploadId }),
    });
    const jobId = await enqueueBackupJob({
      kind: "restore",
      actorUserId: userId,
      actorEmail: auth.session.user.email ?? null,
      uploadId: parsed.data.uploadId,
      password: parsed.data.backupPassword,
    });
    return ok({ jobId }, { status: 202 });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
