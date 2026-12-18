import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { DEMO_EXIT_PATH, DEMO_SCRIPT_COOKIE } from "@/lib/demo-mode";
import { DEMO_PASS_COOKIE, demoPassCookieOptions } from "@/lib/demo-pass";
import { env } from "@/lib/env";
import { assertSameOrigin } from "@/lib/http";

// Always served by production (proxy.ts never forwards /api/demo-mode/*).
export async function POST(request: Request) {
  if (!assertSameOrigin(request)) return fail("FORBIDDEN", "Invalid request origin", 403);
  const response = NextResponse.json({ ok: true, data: { redirectTo: DEMO_EXIT_PATH } });
  response.cookies.set(DEMO_PASS_COOKIE, "", { ...demoPassCookieOptions(env.APP_URL), maxAge: 0 });
  response.cookies.set(DEMO_SCRIPT_COOKIE, "", { path: "/", sameSite: "lax", maxAge: 0 });
  return response;
}
