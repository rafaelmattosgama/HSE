import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePlantAccess: vi.fn(),
  findPlantByCode: vi.fn(),
  setPlantQrReplacement: vi.fn(),
}));

vi.mock("@/lib/rbac/guards", () => ({ requirePlantAccess: mocks.requirePlantAccess }));
vi.mock("@/lib/plant", () => ({ findPlantByCode: mocks.findPlantByCode }));
vi.mock("@/lib/services/plant-qr-service", () => ({ setPlantQrReplacement: mocks.setPlantQrReplacement }));

import { PUT } from "@/app/api/plants/[plantCode]/admin/qr-tokens/replacement/route";

async function put(body: unknown): Promise<Response> {
  const response = await PUT(new Request("http://localhost/api/plants/pl01/admin/qr-tokens/replacement", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ plantCode: "pl01" }) });
  if (!response) throw new Error("the route returned no response");
  return response;
}

describe("QR replacement switch route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePlantAccess.mockResolvedValue({ session: { user: { id: "admin-1" } } });
    mocks.findPlantByCode.mockResolvedValue({ id: "plant-1", code: "pl01" });
  });

  it("turns the switch on for one type and returns that type's state", async () => {
    const state = { type: "KIOSK", active: true, createdAt: null, token: null, replacementAllowed: true };
    mocks.setPlantQrReplacement.mockResolvedValue(state);
    const response = await put({ type: "KIOSK", enabled: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, data: state });
    expect(mocks.setPlantQrReplacement).toHaveBeenCalledWith({
      plantId: "plant-1",
      type: "KIOSK",
      enabled: true,
      actorUserId: "admin-1",
    });
  });

  it("uses the same profiles as the QR card", async () => {
    mocks.requirePlantAccess.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await put({ type: "REPORT", enabled: true })).status).toBe(403);
    expect(mocks.requirePlantAccess).toHaveBeenCalledWith("pl01", ["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
    expect(mocks.setPlantQrReplacement).not.toHaveBeenCalled();
  });

  it.each([
    { type: "REPORT" },
    { type: "OTHER", enabled: true },
    { type: "REPORT", enabled: "yes" },
  ])("rejects an invalid body %j", async (body) => {
    expect((await put(body)).status).toBe(422);
    expect(mocks.setPlantQrReplacement).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown plant", async () => {
    mocks.findPlantByCode.mockResolvedValue(null);
    expect((await put({ type: "REPORT", enabled: false })).status).toBe(404);
    expect(mocks.setPlantQrReplacement).not.toHaveBeenCalled();
  });
});
