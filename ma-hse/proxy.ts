import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { isCutByRestore } from "@/lib/auth/session-cut";
import { isMaintenanceActive } from "@/lib/backup/maintenance";
import { getSessionsValidAfter } from "@/lib/backup/platform-flags";
import { routeDemoInstanceRequest } from "@/lib/demo-instance-routing";
import { routeDemoRequest } from "@/lib/demo-routing";
import { isDemoResetting } from "@/lib/demo-state";
import { readDemoUpstreamState } from "@/lib/demo-upstream";
import { env } from "@/lib/env";
import { MODULE_REQUEST_PATH_HEADER } from "@/lib/role-modules";

// Pages that stay reachable while a restore runs (the N0 follows progress there).
const MAINTENANCE_ALLOWED_PATHS = new Set(["/app/settings/backup"]);

// Maintenance keeps its original scope (the app and plant APIs), now that the matcher is wider.
function isMaintenanceScope(pathname: string) {
  return pathname === "/app" || pathname.startsWith("/app/") || pathname.startsWith("/api/plants/");
}

// The session of the request, with the same restore cut-off as the jwt callback (lib/auth/options.ts):
// the demo instance reads the demo database and would not know about a production restore.
async function readLiveToken(request: NextRequest) {
  const token = await getToken({ req: request, secret: env.NEXTAUTH_SECRET });
  if (!token || (await isCutByRestore(token, getSessionsValidAfter))) return null;
  return token;
}

// Forward the actual request path, replacing any client-supplied value.
// Authorization remains in the server template and API guards.
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (isMaintenanceScope(pathname) && !MAINTENANCE_ALLOWED_PATHS.has(pathname) && await isMaintenanceActive()) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { ok: false, errorCode: "MAINTENANCE", message: "Manutenção em curso. Tente novamente dentro de alguns minutos." },
        { status: 503 },
      );
    }
    return NextResponse.redirect(new URL("/maintenance", request.url));
  }
  const headers = new Headers(request.headers);
  headers.set(MODULE_REQUEST_PATH_HEADER, pathname);

  if (env.DEMO_MODE) {
    // Demo instance: its own rules only; it never forwards anywhere.
    const instanceResponse = await routeDemoInstanceRequest(request, { isResetting: () => isDemoResetting().catch(() => false) });
    if (instanceResponse) return instanceResponse;
  } else {
    // Production: requests of someone in demo mode go to the demo instance (spec §3.3).
    const demoResponse = await routeDemoRequest(request, headers, {
      secret: env.NEXTAUTH_SECRET,
      upstreamUrl: env.DEMO_UPSTREAM_URL,
      readToken: readLiveToken,
      readState: () => readDemoUpstreamState(env.DEMO_UPSTREAM_URL),
    });
    if (demoResponse) return demoResponse;
  }

  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
