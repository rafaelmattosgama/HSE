import { RoleCode } from "@prisma/client";

/** Profiles that open a plant's Administration page. The plant menu shows the entry to the same list. */
export const PLANT_ADMIN_ROLES: RoleCode[] = [
  RoleCode.N0_ADMIN,
  RoleCode.N1_CORPORATE,
  RoleCode.N2_PLANT_MANAGER,
  RoleCode.N3_SAFETY,
];

export function canOpenPlantAdmin(role: RoleCode | null | undefined) {
  return role != null && PLANT_ADMIN_ROLES.includes(role);
}
