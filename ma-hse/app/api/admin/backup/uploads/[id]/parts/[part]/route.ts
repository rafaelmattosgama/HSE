import { fail, ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { BACKUP_KEYS, uploadBackupPart } from "@/lib/backup/backup-storage";
import { BACKUP_UPLOAD_PART_BYTES } from "@/lib/backup/constants";
import { backupErrorResponse, notFoundResponse, UPLOAD_ID_PATTERN } from "@/lib/backup/route-helpers";
import { getUploadSession } from "@/lib/backup/upload-sessions";

const tooLarge = () => fail("BACKUP_PART_TOO_LARGE", "Cada parte pode ter no máximo 8 MB.", 413);

/** Reads the body up to the part limit; cancels the stream and returns null as soon as it is exceeded. */
async function readLimitedBody(request: Request) {
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > BACKUP_UPLOAD_PART_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string; part: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id, part: partParam } = await params;
  if (!UPLOAD_ID_PATTERN.test(id)) return notFoundResponse();
  const part = Number(partParam);
  if (!Number.isInteger(part) || part < 1 || part > 10_000) return fail("INVALID_INPUT", "Número de parte inválido.", 400);
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) return fail("INVALID_INPUT", "Content-Length inválido.", 400);
    if (Number(declared) > BACKUP_UPLOAD_PART_BYTES) return tooLarge();
  }
  try {
    const session = await getUploadSession(id, auth.session.user.id);
    if (session.completed) return fail("BACKUP_UPLOAD_CLOSED", "Este envio já foi concluído.", 409);
    const body = await readLimitedBody(request);
    if (body === null) return tooLarge();
    if (body.length === 0) return fail("INVALID_INPUT", "Parte vazia.", 422);
    await uploadBackupPart(BACKUP_KEYS.upload(id), session.s3UploadId, part, body);
    return ok({ part });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
