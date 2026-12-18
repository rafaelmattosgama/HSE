// Demo instance side of proxy.ts: no sign-in, no backups, and a waiting page while the demo resets.
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_UNAVAILABLE_PATH, decodePathname } from "@/lib/demo-routing";

const PASS_DURING_RESET = ["/api/demo-mode/status", "/api/demo/reset", "/api/health/", DEMO_UNAVAILABLE_PATH, "/_next/"];

// Sign-in happens only in production. The demo shares NEXTAUTH_SECRET with production, so a session
// issued here would be valid there: these next-auth actions are never served by the demo (spec §4).
const NEVER_IN_DEMO_PREFIXES = ["/api/auth/signin", "/api/auth/callback"];

function isNeverInDemo(pathname: string) {
  return (
    NEVER_IN_DEMO_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    // The backup bucket and pg tools belong to production: never reachable from the demo (spec §6).
    pathname === "/api/admin/backup" ||
    pathname.startsWith("/api/admin/backup/")
  );
}

export async function routeDemoInstanceRequest(request: NextRequest, deps: { isResetting: () => Promise<boolean> }) {
  // Rules run on the decoded path, as the route matcher sees it; a path that does not decode is refused.
  const pathname = decodePathname(request.nextUrl.pathname);
  if (pathname === null || isNeverInDemo(pathname)) {
    return NextResponse.json({ ok: false, errorCode: "NOT_FOUND", message: "Not available in demo mode" }, { status: 404 });
  }
  if (PASS_DURING_RESET.some((prefix) => pathname.startsWith(prefix))) return null;
  if (!(await deps.isResetting())) return null;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { ok: false, errorCode: "DEMO_UNAVAILABLE", message: "The demo is being reset." },
      { status: 503 },
    );
  }
  const target = new URL(DEMO_UNAVAILABLE_PATH, request.url);
  target.searchParams.set("motivo", "reiniciar");
  return NextResponse.rewrite(target);
}
