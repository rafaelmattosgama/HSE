import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { fail } from "@/lib/api";
import { getServerAuthSession } from "@/lib/auth/session";
import { DEMO_HOME_PATH } from "@/lib/demo-mode";
import { DEMO_PASS_COOKIE, demoPassCookieOptions, signDemoPass } from "@/lib/demo-pass";
import { mapProductionRolesToDemo } from "@/lib/demo-roles";
import { env } from "@/lib/env";
import { assertSameOrigin } from "@/lib/http";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

// Production only: reads the real account and gives the browser a signed demo pass.
export async function POST(request: NextRequest) {
  if (env.DEMO_MODE) return fail("NOT_FOUND", "Not found", 404);
  if (!assertSameOrigin(request)) return fail("FORBIDDEN", "Invalid request origin", 403);

  const session = await getServerAuthSession();
  if (!session?.user?.id) return fail("UNAUTHORIZED", "Login required", 401);

  const token = await getToken({ req: request, secret: env.NEXTAUTH_SECRET });
  if (!token?.sub || token.sub !== session.user.id || typeof token.authTime !== "number") {
    return fail("DEMO_SESSION_TOO_OLD", "Sign out and sign in again to use demo mode.", 409);
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      language: true,
      plantRoles: { select: { role: { select: { code: true } }, plant: { select: { isActive: true } } } },
    },
  });
  if (!user) return fail("UNAUTHORIZED", "Login required", 401);

  const roles = mapProductionRolesToDemo(
    user.plantRoles.map((entry) => ({ role: entry.role.code, plantActive: Boolean(entry.plant?.isActive) })),
  );
  if (!roles.length) return fail("DEMO_NO_ROLE", "Your account has no role assigned.", 403);

  const value = signDemoPass(
    { v: 1, uid: user.id, authTime: token.authTime, name: user.name, email: user.email, language: user.language, roles },
    env.NEXTAUTH_SECRET,
  );
  const response = NextResponse.json({ ok: true, data: { redirectTo: DEMO_HOME_PATH } });
  response.cookies.set(DEMO_PASS_COOKIE, value, demoPassCookieOptions(env.APP_URL));
  logger.info({ userId: user.id, roles: roles.map((grant) => grant.role) }, "demo_mode_activated");
  return response;
}
