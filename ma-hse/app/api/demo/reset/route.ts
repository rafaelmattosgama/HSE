import { after } from "next/server";
import { fail, ok } from "@/lib/api";
import { getServerAuthSession } from "@/lib/auth/session";
import { DEMO_HOME_PATH, isDemoMode } from "@/lib/demo-mode";
import { beginDemoReset, completeDemoReset, DemoResetInProgressError } from "@/lib/demo-reset";
import { logger } from "@/lib/logger";

// Demo instance only: any user in demo mode may reset the shared demo (spec §2).
// Answers at once; the reset (~45 s) finishes in the background while pages show the waiting page.
export async function POST() {
  if (!isDemoMode()) return fail("NOT_FOUND", "Not found", 404);

  const session = await getServerAuthSession();
  if (!session?.user?.id) return fail("UNAUTHORIZED", "Login required", 401);
  const requestedBy = session.user.id;

  try {
    await beginDemoReset(requestedBy);
  } catch (error) {
    if (error instanceof DemoResetInProgressError) {
      return fail("DEMO_RESET_IN_PROGRESS", "A demo reset is already running.", 409);
    }
    logger.error({ err: error }, "demo_reset_start_failed");
    return fail("DEMO_RESET_FAILED", "Could not reset the demo.", 500);
  }

  after(() => completeDemoReset(requestedBy).then(() => undefined, () => undefined));
  return ok({ redirectTo: DEMO_HOME_PATH }, { status: 202 });
}
