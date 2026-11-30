import { randomUUID } from "node:crypto";
import { BACKUP_KEYS, startBackupUpload } from "@/lib/backup/backup-storage";
import { BackupError } from "@/lib/backup/errors";
import { getReadyBackupRedis } from "@/lib/backup/redis";

const SESSION_TTL_SECONDS = 24 * 60 * 60;
const sessionKey = (uploadId: string) => `backup:upload:${uploadId}`;

export type BackupUploadSession = { uploadId: string; userId: string; s3UploadId: string; completed: boolean; createdAt: string };

async function saveSession(session: BackupUploadSession) {
  await (await getReadyBackupRedis()).set(sessionKey(session.uploadId), JSON.stringify(session), "EX", SESSION_TTL_SECONDS);
}

export async function createUploadSession(userId: string) {
  const uploadId = randomUUID();
  const s3UploadId = await startBackupUpload(BACKUP_KEYS.upload(uploadId));
  const session: BackupUploadSession = { uploadId, userId, s3UploadId, completed: false, createdAt: new Date().toISOString() };
  await saveSession(session);
  return session;
}

export async function getUploadSession(uploadId: string, userId: string) {
  const raw = await (await getReadyBackupRedis()).get(sessionKey(uploadId));
  const session = raw ? (JSON.parse(raw) as BackupUploadSession) : null;
  if (!session || session.userId !== userId) {
    throw new BackupError("BACKUP_NOT_FOUND", "Envio de backup não encontrado ou expirado.");
  }
  return session;
}

export async function markUploadCompleted(session: BackupUploadSession) {
  await saveSession({ ...session, completed: true });
}

export async function deleteUploadSession(uploadId: string) {
  await (await getReadyBackupRedis()).del(sessionKey(uploadId));
}
