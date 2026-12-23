import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class PlantQrReplacementLockedError extends Error {}
  class PlantQrDemoDisabledError extends Error {}
  return {
    PlantQrReplacementLockedError,
    PlantQrDemoDisabledError,
    env: { APP_URL: "http://localhost:3000" },
    requirePlantAccess: vi.fn(),
    findPlantByCode: vi.fn(),
    regeneratePlantToken: vi.fn(),
    getPlantQrState: vi.fn(),
    tokens: { updateMany: vi.fn() },
  };
});

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/rbac/guards", () => ({ requirePlantAccess: mocks.requirePlantAccess }));
vi.mock("@/lib/plant", () => ({ findPlantByCode: mocks.findPlantByCode }));
vi.mock("@/lib/prisma", () => ({ prisma: { plantAccessToken: mocks.tokens } }));
vi.mock("@/lib/auth/plant-token", () => ({
  regeneratePlantToken: mocks.regeneratePlantToken,
  PlantQrReplacementLockedError: mocks.PlantQrReplacementLockedError,
  PlantQrDemoDisabledError: mocks.PlantQrDemoDisabledError,
}));
vi.mock("@/lib/services/plant-qr-service", () => ({ getPlantQrState: mocks.getPlantQrState }));

import { GET, POST } from "@/app/api/plants/[plantCode]/admin/qr-tokens/route";

const QR_TOKENS_URL = "http://localhost/api/plants/pl01/admin/qr-tokens";

function context() {
  return { params: Promise.resolve({ plantCode: "pl01" }) };
}

async function post(body: Record<string, unknown>): Promise<Response> {
  const response = await POST(new Request(QR_TOKENS_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }), context());
  if (!response) throw new Error("the route returned no response");
  return response;
}

async function get(): Promise<Response> {
  const response = await GET(new Request(QR_TOKENS_URL), context());
  if (!response) throw new Error("the route returned no response");
  return response;
}

describe("plant QR tokens route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePlantAccess.mockResolvedValue({ session: { user: { id: "admin-1" } } });
    mocks.findPlantByCode.mockResolvedValue({ id: "plant-1", code: "pl01" });
  });

  it("returns the plant's QR summary, never the stored rows", async () => {
    const state = {
      REPORT: { type: "REPORT", active: true, createdAt: "2026-12-01T10:00:00.000Z", token: "report-token", replacementAllowed: false },
      KIOSK: { type: "KIOSK", active: false, createdAt: null, token: null, replacementAllowed: false },
    };
    mocks.getPlantQrState.mockResolvedValue(state);
    const response = await get();
    expect(await response.json()).toEqual({ ok: true, data: state });
    expect(mocks.getPlantQrState).toHaveBeenCalledWith("plant-1");
  });

  it("only lets N0 to N3 manage QR codes", async () => {
    mocks.requirePlantAccess.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await post({ type: "REPORT", regenerate: true })).status).toBe(403);
    expect(mocks.requirePlantAccess).toHaveBeenCalledWith("pl01", ["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
    expect(mocks.regeneratePlantToken).not.toHaveBeenCalled();
  });

  it("returns the new QR with its public link", async () => {
    mocks.regeneratePlantToken.mockResolvedValue({
      token: "new-token",
      createdAt: new Date("2026-12-23T09:00:00.000Z"),
      replaced: false,
    });
    const response = await post({ type: "KIOSK", regenerate: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      data: {
        type: "KIOSK",
        token: "new-token",
        path: "/r/pl01/kiosk",
        publicUrl: "http://localhost:3000/r/pl01/kiosk?t=new-token",
        createdAt: "2026-12-23T09:00:00.000Z",
        replaced: false,
      },
    });
    expect(mocks.regeneratePlantToken).toHaveBeenCalledWith({ plantId: "plant-1", type: "KIOSK", actorUserId: "admin-1" });
  });

  it.each([
    { error: new mocks.PlantQrReplacementLockedError("protected"), errorCode: "QR_REPLACEMENT_LOCKED" },
    { error: new mocks.PlantQrDemoDisabledError("demo"), errorCode: "QR_DEMO_DISABLED" },
  ])("answers 403 $errorCode", async ({ error, errorCode }) => {
    mocks.regeneratePlantToken.mockRejectedValue(error);
    const response = await post({ type: "REPORT", regenerate: true });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ok: false, errorCode });
  });

  it.each([
    { type: "REPORT" },
    { type: "REPORT", regenerate: false },
    { type: "REPORT", regenerate: true, revoke: true },
    { type: "KIOSK" },
  ])("requires exactly one explicit action: %j", async (body) => {
    expect((await post(body)).status).toBe(422);
    expect(mocks.regeneratePlantToken).not.toHaveBeenCalled();
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
  });

  it("keeps emergency revocation without creating a token", async () => {
    const response = await post({ type: "REPORT", revoke: true });
    expect(response.status).toBe(200);
    expect(mocks.tokens.updateMany).toHaveBeenCalledWith({
      where: { plantId: "plant-1", type: "REPORT", isActive: true, revokedAt: null },
      data: { isActive: false, revokedAt: expect.any(Date) },
    });
    expect(mocks.regeneratePlantToken).not.toHaveBeenCalled();
  });
});
