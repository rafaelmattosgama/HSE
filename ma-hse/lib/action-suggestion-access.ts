import { RoleCode } from "@prisma/client";

export const ACTION_SUGGESTION_ROLES: readonly RoleCode[] = [
  RoleCode.N1_CORPORATE,
  RoleCode.N2_PLANT_MANAGER,
  RoleCode.N3_SAFETY,
  RoleCode.N4_SUPERVISOR,
];

export function canUseActionSuggestions(
  plantRoles: ReadonlyArray<{ plantCode?: string | null; role: RoleCode }>,
  plantCode: string,
) {
  return plantRoles.some((entry) =>
    ACTION_SUGGESTION_ROLES.includes(entry.role)
    && (entry.role === RoleCode.N1_CORPORATE || entry.plantCode === plantCode));
}
