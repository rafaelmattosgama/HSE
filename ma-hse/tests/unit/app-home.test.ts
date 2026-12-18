import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  lastPlant: { value: undefined as string | undefined },
  redirect: vi.fn((target: string) => {
    throw new Error(`NEXT_REDIRECT ${target}`);
  }),
}));
vi.mock("@/lib/auth/session", () => ({ getRequestSession: mocks.session }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (mocks.lastPlant.value ? { value: mocks.lastPlant.value } : undefined) }),
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import AppHomePage from "@/app/(secure)/app/page";
import { resolveAppHome } from "@/lib/app-home";

const globalRole = (role: RoleCode) => ({ plantCode: null, role });
const plant = (plantCode: string, role: RoleCode) => ({ plantCode, role });

describe("resolveAppHome", () => {
  it("sends N0 to settings, N1 to the corporate view and plant roles to their dashboards", () => {
    expect(resolveAppHome([globalRole(RoleCode.N0_ADMIN)], undefined).homeHref).toBe("/app/settings");
    expect(resolveAppHome([globalRole(RoleCode.N1_CORPORATE)], undefined).homeHref).toBe("/app/corporate");
    for (const role of [RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY, RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR, RoleCode.N6_HR]) {
      expect(resolveAppHome([plant("pl01", role)], undefined).homeHref, role).toBe("/app/pl01/dashboards");
    }
  });

  it("prefers the last plant used, when the user still has it", () => {
    const roles = [plant("pl01", RoleCode.N3_SAFETY), plant("pl02", RoleCode.N3_SAFETY)];
    expect(resolveAppHome(roles, "pl02").homeHref).toBe("/app/pl02/dashboards");
    // Back from demo mode the cookie may still name a demo plant: fall back to the first real one.
    expect(resolveAppHome(roles, "demo-lis").homeHref).toBe("/app/pl01/dashboards");
    expect(resolveAppHome(roles, "all").homeHref).toBe("/app/all/communications");
    expect(resolveAppHome([plant("pl01", RoleCode.N3_SAFETY)], "all").homeHref).toBe("/app/pl01/dashboards");
  });

  it("reports the roles the layout uses for onboarding", () => {
    expect(resolveAppHome([globalRole(RoleCode.N1_CORPORATE)], undefined)).toMatchObject({
      primaryPlantCode: undefined, hasN0Role: false, hasN1Role: true, availablePlantCodes: [],
    });
  });
});

describe("/app page", () => {
  beforeEach(() => {
    mocks.redirect.mockClear();
    mocks.lastPlant.value = undefined;
  });

  it("redirects to the user's home", async () => {
    mocks.session.mockResolvedValue({ user: { plantRoles: [globalRole(RoleCode.N0_ADMIN)] } });
    await expect(AppHomePage()).rejects.toThrow("NEXT_REDIRECT /app/settings");
    mocks.session.mockResolvedValue({ user: { plantRoles: [globalRole(RoleCode.N1_CORPORATE)] } });
    await expect(AppHomePage()).rejects.toThrow("NEXT_REDIRECT /app/corporate");
    mocks.lastPlant.value = "pl02";
    mocks.session.mockResolvedValue({ user: { plantRoles: [plant("pl01", RoleCode.N5_OPERATOR), plant("pl02", RoleCode.N5_OPERATOR)] } });
    await expect(AppHomePage()).rejects.toThrow("NEXT_REDIRECT /app/pl02/dashboards");
  });

  it("sends someone without a session to the login", async () => {
    mocks.session.mockResolvedValue(null);
    await expect(AppHomePage()).rejects.toThrow("NEXT_REDIRECT /login");
  });
});
