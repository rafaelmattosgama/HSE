import { ok } from "@/lib/api";
import { requireN0 } from "@/lib/auth/require-n0";
import { describeBackupJob, getBackupJob } from "@/lib/backup/backup-jobs";
import { BACKUP_ID_PATTERN, notFoundResponse } from "@/lib/backup/route-helpers";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!BACKUP_ID_PATTERN.test(id)) return notFoundResponse();
  const job = await getBackupJob(id);
  if (!job) return notFoundResponse();
  return ok(await describeBackupJob(job));
}
