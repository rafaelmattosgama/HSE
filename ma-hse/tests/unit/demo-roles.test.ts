import { RoleCode } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { mapProductionRolesToDemo } from "@/lib/demo-roles";

describe("mapProductionRolesToDemo", () => {
  it("keeps N0 and N1 global", () => {
    expect(mapProductionRolesToDemo([{ role: RoleCode.N1_CORPORATE, plantActive: false }])).toEqual([
      { role: RoleCode.N1_CORPORATE, scope: "GLOBAL" },
    ]);
    expect(mapProductionRolesToDemo([{ role: RoleCode.N0_ADMIN, plantActive: false }])).toEqual([
      { role: RoleCode.N0_ADMIN, scope: "GLOBAL" },
    ]);
  });

  it("applies each plant role once to the demo plants, ignoring inactive plants", () => {
    expect(
      mapProductionRolesToDemo([
        { role: RoleCode.N6_HR, plantActive: true },
        { role: RoleCode.N3_SAFETY, plantActive: true },
        { role: RoleCode.N3_SAFETY, plantActive: true },
        { role: RoleCode.N2_PLANT_MANAGER, plantActive: false },
      ]),
    ).toEqual([
      { role: RoleCode.N3_SAFETY, scope: "PLANTS" },
      { role: RoleCode.N6_HR, scope: "PLANTS" },
    ]);
  });

  it("returns nothing for an account without roles", () => {
    expect(mapProductionRolesToDemo([])).toEqual([]);
  });
});
