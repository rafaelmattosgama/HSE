import { ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { enqueueBackupJob } from "@/lib/backup/backup-jobs";
import { backupErrorResponse } from "@/lib/backup/route-helpers";
import { parseBody } from "@/lib/http";
import { backupExportInput } from "@/lib/validation/dtos";

export async function POST(request: Request) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const parsed = await parseBody(request, backupExportInput);
  if ("error" in parsed) return parsed.error;
  try {
    const jobId = await enqueueBackupJob({
      kind: "export",
      actorUserId: auth.session.user.id,
      actorEmail: auth.session.user.email ?? null,
      password: parsed.data.password,
    });
    return ok({ jobId }, { status: 202 });
  } catch (error) {
    return backupErrorResponse(error);
  }
}
