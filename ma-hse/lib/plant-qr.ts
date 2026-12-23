import { PlantAccessTokenType, RoleCode } from "@prisma/client";

/** Profiles that see, share and generate a plant's QR codes and switch their replacement on or off. */
export const QR_TOKEN_MANAGER_ROLES: RoleCode[] = [
  RoleCode.N0_ADMIN,
  RoleCode.N1_CORPORATE,
  RoleCode.N2_PLANT_MANAGER,
  RoleCode.N3_SAFETY,
];

export function canManagePlantQr(role: RoleCode | null | undefined) {
  return Boolean(role && QR_TOKEN_MANAGER_ROLES.includes(role));
}

/** What the admin QR card shows for one QR type. Never carries the hash or the sealed copy. */
export type PlantQrState = {
  type: PlantAccessTokenType;
  /** At least one active token of this type exists. */
  active: boolean;
  /** Creation time (ISO) of the newest active token. */
  createdAt: string | null;
  /** The active token, once the server holds a readable copy of it. */
  token: string | null;
  /** "Allow replacing the QR" is on for this plant and type. */
  replacementAllowed: boolean;
};

export type PlantQrStates = Record<PlantAccessTokenType, PlantQrState>;

/** Per plant and per type: whether the next generation may replace the active QR. */
export type PlantQrReplacement = Record<PlantAccessTokenType, boolean>;

export const DEFAULT_QR_REPLACEMENT: PlantQrReplacement = {
  [PlantAccessTokenType.REPORT]: false,
  [PlantAccessTokenType.KIOSK]: false,
};

export function plantQrPath(plantCode: string, type: PlantAccessTokenType) {
  return type === PlantAccessTokenType.REPORT ? `/r/${plantCode}/report` : `/r/${plantCode}/kiosk`;
}
