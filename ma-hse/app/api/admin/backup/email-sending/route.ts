import { ok } from "@/lib/api";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { requireN0 } from "@/lib/auth/require-n0";
import { enableOutboundEmail } from "@/lib/backup/platform-flags";

export async function POST() {
  const auth = await requireN0();
  if ("error" in auth) return auth.error;
  await enableOutboundEmail();
  await writeAuditLog({
    entityType: "SYSTEM_BACKUP",
    entityId: "email-sending",
    action: "EMAIL_SENDING_ENABLED",
    actorUserId: auth.session.user.id,
    diff: buildDiff(null, { enabled: true }),
  });
  return ok({ enabled: true });
}
