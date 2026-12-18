// Production side of demo mode: which requests go to the demo instance (spec §3.3).
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_PASS_COOKIE, isDemoPassForSession, verifyDemoPass } from "@/lib/demo-pass";

export type DemoUpstreamState = "ready" | "resetting" | "down";
export const DEMO_UNAVAILABLE_PATH = "/demo-mode/indisponivel";

const ALWAYS_PRODUCTION_EXACT = new Set(["/login", "/maintenance", "/favicon.ico"]);
const ALWAYS_PRODUCTION_PREFIXES = [
  "/api/auth/signin",
  "/api/auth/callback",
  "/api/demo-mode/",
  "/demo-mode/",
  "/api/health/",
  "/_next/static/",
  "/_next/image",
];

/**
 * The path as the route matcher of the receiving process sees it: each segment percent-decoded
 * (so "%63allback" is "callback" and "callback%2Fcredentials" is "callback/credentials").
 * Null when a segment does not decode. Path rules must run on this, never on the raw path.
 */
export function decodePathname(pathname: string): string | null {
  try {
    return pathname.split("/").map((segment) => decodeURIComponent(segment)).join("/");
  } catch {
    return null;
  }
}

export function isAlwaysProductionPath(pathname: string) {
  const decoded = decodePathname(pathname);
  if (decoded === null) return true; // Undecodable: keep it in production.
  return ALWAYS_PRODUCTION_EXACT.has(decoded) || ALWAYS_PRODUCTION_PREFIXES.some((prefix) => decoded.startsWith(prefix));
}

export type DemoRoutingDeps = {
  secret: string;
  upstreamUrl: string;
  readToken: (request: NextRequest) => Promise<{ sub?: string | null; authTime?: number | null } | null>;
  readState: () => Promise<DemoUpstreamState>;
};

/** The response for someone in demo mode, or null to carry on in production. */
export async function routeDemoRequest(request: NextRequest, forwardHeaders: Headers, deps: DemoRoutingDeps) {
  const pathname = request.nextUrl.pathname;
  const cookie = request.cookies.get(DEMO_PASS_COOKIE)?.value;
  if (!cookie || isAlwaysProductionPath(pathname)) return null;

  const pass = verifyDemoPass(cookie, deps.secret);
  const token = pass ? await deps.readToken(request) : null;
  if (!isDemoPassForSession(pass, token)) {
    const response = NextResponse.next({ request: { headers: forwardHeaders } });
    response.cookies.set(DEMO_PASS_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  }

  const state = await deps.readState();
  if (state !== "ready") {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { ok: false, errorCode: "DEMO_UNAVAILABLE", message: "Demo mode is not available right now." },
        { status: 503 },
      );
    }
    const target = new URL(DEMO_UNAVAILABLE_PATH, request.url);
    target.searchParams.set("motivo", state === "resetting" ? "reiniciar" : "em-baixo");
    return NextResponse.rewrite(target);
  }

  // x-forwarded-host is not set here: Next's rewrite proxy overwrites it with the incoming Host
  // header, which nginx keeps as the public host (Host $host), so server actions see that host.
  const headers = new Headers(forwardHeaders);
  headers.set("x-forwarded-proto", request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(/:$/, ""));
  const target = new URL(deps.upstreamUrl);
  target.pathname = pathname;
  target.search = request.nextUrl.search;
  return NextResponse.rewrite(target, { request: { headers } });
}
