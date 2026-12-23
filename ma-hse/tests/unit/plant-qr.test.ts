import { PlantAccessTokenType, RoleCode } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { canManagePlantQr, plantQrPath, QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";

describe("plant QR helpers", () => {
  it.each([RoleCode.N0_ADMIN, RoleCode.N1_CORPORATE, RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY])(
    "lets %s manage the plant's QR codes",
    (role) => {
      expect(canManagePlantQr(role)).toBe(true);
    },
  );

  it.each([RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR, RoleCode.N6_HR, undefined, null])(
    "keeps the plant's QR codes away from %s",
    (role) => {
      expect(canManagePlantQr(role)).toBe(false);
    },
  );

  it("lists exactly the four admin profiles", () => {
    expect(QR_TOKEN_MANAGER_ROLES).toEqual(["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
  });

  it("builds the public path of each QR type", () => {
    expect(plantQrPath("pl01", PlantAccessTokenType.REPORT)).toBe("/r/pl01/report");
    expect(plantQrPath("pl01", PlantAccessTokenType.KIOSK)).toBe("/r/pl01/kiosk");
  });
});
