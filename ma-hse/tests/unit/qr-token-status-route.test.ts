import { PlantAccessTokenType } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePlantAccess: vi.fn(),
  findPlantByCode: vi.fn(),
  verifyPlantToken: vi.fn(),
}));

vi.mock("@/lib/rbac/guards", () => ({ requirePlantAccess: mocks.requirePlantAccess }));
vi.mock("@/lib/plant", () => ({ findPlantByCode: mocks.findPlantByCode }));
vi.mock("@/lib/auth/plant-token", () => ({ verifyPlantToken: mocks.verifyPlantToken }));

import { POST } from "@/app/api/plants/[plantCode]/admin/qr-tokens/status/route";

function post(body: unknown) {
  return POST(new Request("http://localhost/api/plants/pl01/admin/qr-tokens/status", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ plantCode: "pl01" }) });
}

describe("QR token status route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePlantAccess.mockResolvedValue({ session: { user: { id: "admin-1" } } });
    mocks.findPlantByCode.mockResolvedValue({ id: "plant-1", code: "pl01" });
  });

  it.each([
    { record: { id: "token-1" }, active: true },
    { record: null, active: false },
  ])("reports whether the saved token is still active ($active)", async ({ record, active }) => {
    mocks.verifyPlantToken.mockResolvedValue(record);
    const response = await post({ type: "REPORT", token: "saved-token" });
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ ok: true, data: { active } });
    // A valid copy from the admin's browser is kept by the server, so the QR becomes visible everywhere.
    expect(mocks.verifyPlantToken).toHaveBeenCalledWith({
      plantId: "plant-1",
      type: PlantAccessTokenType.REPORT,
      token: "saved-token",
      rememberValue: true,
    });
  });

  it("requires the same admin access as the QR token manager", async () => {
    mocks.requirePlantAccess.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await post({ type: "KIOSK", token: "saved-token" }))?.status).toBe(403);
    expect(mocks.requirePlantAccess).toHaveBeenCalledWith("pl01", ["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
    expect(mocks.verifyPlantToken).not.toHaveBeenCalled();
  });

  it("rejects a missing token without querying", async () => {
    expect((await post({ type: "KIOSK", token: "" }))?.status).toBe(422);
    expect(mocks.verifyPlantToken).not.toHaveBeenCalled();
  });
});
