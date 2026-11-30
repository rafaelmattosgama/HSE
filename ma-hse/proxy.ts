import { NextResponse, type NextRequest } from "next/server";
import { isMaintenanceActive } from "@/lib/backup/maintenance";
import { MODULE_REQUEST_PATH_HEADER } from "@/lib/role-modules";

// Pages that stay reachable while a restore runs (the N0 follows progress there).
const MAINTENANCE_ALLOWED_PATHS = new Set(["/app/settings/backup"]);

// Forward the actual request path, replacing any client-supplied value.
// Authorization remains in the server template and API guards.
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (!MAINTENANCE_ALLOWED_PATHS.has(pathname) && await isMaintenanceActive()) {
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
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/app/:path*", "/api/plants/:path*"] };
