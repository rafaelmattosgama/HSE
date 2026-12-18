// Demo instance: each person in demo mode has a shadow account in ehs_demo with the id of
// their real account, so sessions and permission checks work unchanged (spec §4).
import { OnboardingStatus } from "@prisma/client";
import { cookies } from "next/headers";
import { DEMO_PLANTS } from "@/lib/demo-mode";
import { DEMO_PASS_COOKIE, isDemoPassForSession, verifyDemoPass, type DemoPass } from "@/lib/demo-pass";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { CURRENT_ONBOARDING_VERSION } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";

type Binding = { plantId: string | null; roleId: string };
const bindingKey = (binding: Binding) => `${binding.plantId ?? "*"}:${binding.roleId}`;

/** Creates or updates the shadow account; writes only when something changed. */
export async function ensureDemoShadowUser(pass: DemoPass): Promise<"unchanged" | "synced"> {
  const [plants, roles, current] = await Promise.all([
    prisma.plant.findMany({ where: { code: { in: DEMO_PLANTS.map((plant) => plant.code) } }, select: { id: true } }),
    prisma.role.findMany({ where: { code: { in: pass.roles.map((grant) => grant.role) } }, select: { id: true, code: true } }),
    prisma.user.findUnique({
      where: { id: pass.uid },
      select: {
        name: true,
        email: true,
        language: true,
        isActive: true,
        passwordHash: true,
        forcePasswordChange: true,
        plantRoles: { select: { id: true, plantId: true, roleId: true } },
      },
    }),
  ]);

  const roleIdByCode = new Map(roles.map((role) => [role.code, role.id]));
  const desired: Binding[] = pass.roles.flatMap((grant): Binding[] => {
    const roleId = roleIdByCode.get(grant.role);
    if (!roleId) return [];
    return grant.scope === "GLOBAL" ? [{ plantId: null, roleId }] : plants.map((plant) => ({ plantId: plant.id, roleId }));
  });
  const desiredKeys = new Set(desired.map(bindingKey));
  const currentBindings = current?.plantRoles ?? [];
  const currentKeys = new Set(currentBindings.map(bindingKey));

  // A password set on the shadow inside the demo (e.g. by a demo admin) is wiped: no one signs in to the demo.
  const sameProfile = Boolean(
    current &&
      current.isActive &&
      current.passwordHash === null &&
      current.forcePasswordChange !== true &&
      current.name === pass.name &&
      current.email === pass.email &&
      current.language === pass.language,
  );
  const sameRoles = desiredKeys.size === currentKeys.size && [...desiredKeys].every((key) => currentKeys.has(key));
  if (sameProfile && sameRoles) return "unchanged";

  await prisma.$transaction(async (tx) => {
    if (pass.email) {
      await tx.user.updateMany({ where: { email: pass.email, NOT: { id: pass.uid } }, data: { email: null } });
    }
    await tx.user.upsert({
      where: { id: pass.uid },
      update: { name: pass.name, email: pass.email, language: pass.language, isActive: true, passwordHash: null, forcePasswordChange: false },
      create: {
        id: pass.uid,
        name: pass.name,
        email: pass.email,
        language: pass.language,
        isActive: true,
        passwordHash: null,
        forcePasswordChange: false,
        onboardingStatus: OnboardingStatus.DISMISSED,
        onboardingVersion: CURRENT_ONBOARDING_VERSION,
      },
    });
    const stale = currentBindings.filter((binding) => !desiredKeys.has(bindingKey(binding))).map((binding) => binding.id);
    if (stale.length) await tx.userPlantRole.deleteMany({ where: { id: { in: stale } } });
    const missing = desired.filter((binding) => !currentKeys.has(bindingKey(binding)));
    if (missing.length) {
      await tx.userPlantRole.createMany({ data: missing.map((binding) => ({ userId: pass.uid, ...binding })), skipDuplicates: true });
    }
  });
  logger.info({ userId: pass.uid, roles: pass.roles.map((grant) => grant.role) }, "demo_shadow_user_synced");
  return "synced";
}

/** Called from the NextAuth session callback in the demo instance (lib/auth/options.ts). */
export async function syncDemoShadowFromRequest(token: { sub?: string | null; authTime?: number | null }) {
  let value: string | undefined;
  try {
    value = (await cookies()).get(DEMO_PASS_COOKIE)?.value;
  } catch {
    return; // Outside a request (worker, scripts): nothing to sync.
  }
  const pass = verifyDemoPass(value, env.NEXTAUTH_SECRET);
  if (!isDemoPassForSession(pass, token)) return;
  try {
    await ensureDemoShadowUser(pass);
  } catch (error) {
    logger.error({ err: error, userId: pass.uid }, "demo_shadow_user_sync_failed");
  }
}
