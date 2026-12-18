import { fail, ok } from "@/lib/api";
import { isDemoResetting } from "@/lib/demo-state";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

// Demo instance only: production asks this before forwarding (lib/demo-upstream.ts).
export async function GET() {
  if (!env.DEMO_MODE) return fail("NOT_FOUND", "Not found", 404);
  try {
    return ok({ state: (await isDemoResetting()) ? "resetting" : "ready" });
  } catch {
    return fail("DEMO_STATE_UNAVAILABLE", "Demo state unavailable", 503);
  }
}
