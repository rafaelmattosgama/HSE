import type { RoleCode } from "@prisma/client";

export type DemoRoleGrant = { role: RoleCode; scope: "GLOBAL" | "PLANTS" };
export type ProductionRoleEntry = { role: RoleCode; plantActive: boolean };

const GLOBAL_ROLES: ReadonlySet<string> = new Set(["N0_ADMIN", "N1_CORPORATE"]);
const ROLE_ORDER = [
  "N0_ADMIN",
  "N1_CORPORATE",
  "N2_PLANT_MANAGER",
  "N3_SAFETY",
  "N4_SUPERVISOR",
  "N5_OPERATOR",
  "N6_HR",
] as const satisfies readonly RoleCode[];

/**
 * Spec §4: N0/N1 stay global; every other role the user has (in an active plant, as the
 * session counts it) applies to both demo plants, without a department.
 */
export function mapProductionRolesToDemo(entries: ProductionRoleEntry[]): DemoRoleGrant[] {
  const roles = new Set<string>();
  for (const entry of entries) {
    if (GLOBAL_ROLES.has(entry.role) || entry.plantActive) roles.add(entry.role);
  }
  return ROLE_ORDER.filter((role) => roles.has(role)).map((role) => ({
    role,
    scope: GLOBAL_ROLES.has(role) ? "GLOBAL" : "PLANTS",
  }));
}
