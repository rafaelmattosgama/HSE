import { Readable } from "node:stream";
import { fail } from "@/lib/api";
import { BackupError, backupErrorStatus } from "@/lib/backup/errors";
import { consumeRateLimit } from "@/lib/rate-limit";

export const BACKUP_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const UPLOAD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function backupErrorResponse(error: unknown) {
  if (error instanceof BackupError) return fail(error.code, error.message, backupErrorStatus(error.code));
  throw error;
}

export function notFoundResponse() {
  return fail("BACKUP_NOT_FOUND", "Ficheiro de backup não encontrado ou expirado.", 404);
}

export async function enforceBackupPasswordRateLimit(userId: string) {
  const result = await consumeRateLimit(`backup-password:${userId}`, 5, 15 * 60);
  if (!result.allowed) {
    throw new BackupError("BACKUP_RATE_LIMITED", "Demasiadas tentativas. Tente de novo dentro de 15 minutos.");
  }
}

export function streamDownload(body: Readable, fileName: string, size: number | null) {
  const headers = new Headers({
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="${fileName}"`,
    "cache-control": "no-store",
  });
  if (size !== null) headers.set("content-length", String(size));
  return new Response(Readable.toWeb(body) as ReadableStream, { headers });
}
