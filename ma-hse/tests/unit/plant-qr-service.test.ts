import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tokens: { findMany: vi.fn() },
  parameters: { findUnique: vi.fn(), upsert: vi.fn() },
  auditLog: { create: vi.fn() },
  queryRaw: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    plantAccessToken: mocks.tokens,
    systemParameter: mocks.parameters,
    auditLog: mocks.auditLog,
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/plant-token-crypto", () => ({
  openPlantToken: (value: string | null) => (value?.startsWith("sealed:") ? value.slice("sealed:".length) : null),
}));

import { getPlantQrState, setPlantQrReplacement } from "@/lib/services/plant-qr-service";

const DECEMBER_1 = new Date("2026-12-01T10:00:00.000Z");
const NOVEMBER_1 = new Date("2026-11-01T10:00:00.000Z");
const SWITCH_KEY = { plantId_key: { plantId: "plant-1", key: "PLANT_QR_REPLACEMENT" } };

describe("plant QR state", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.parameters.findUnique.mockResolvedValue(null);
    mocks.transaction.mockImplementation(async (callback) => callback({
      systemParameter: mocks.parameters,
      auditLog: mocks.auditLog,
      $queryRaw: mocks.queryRaw,
    }));
  });

  it("describes each QR type without ever reading the stored hash", async () => {
    mocks.tokens.findMany.mockResolvedValue([
      { type: "REPORT", createdAt: DECEMBER_1, tokenCiphertext: "sealed:report-token" },
      { type: "KIOSK", createdAt: NOVEMBER_1, tokenCiphertext: null },
    ]);

    expect(await getPlantQrState("plant-1")).toEqual({
      REPORT: { type: "REPORT", active: true, createdAt: DECEMBER_1.toISOString(), token: "report-token", replacementAllowed: false },
      KIOSK: { type: "KIOSK", active: true, createdAt: NOVEMBER_1.toISOString(), token: null, replacementAllowed: false },
    });
    expect(mocks.tokens.findMany).toHaveBeenCalledWith({
      where: { plantId: "plant-1", isActive: true, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { type: true, createdAt: true, tokenCiphertext: true },
    });
  });

  it("reports a plant without any QR", async () => {
    mocks.tokens.findMany.mockResolvedValue([]);
    const state = await getPlantQrState("plant-1");
    expect(state.REPORT).toEqual({ type: "REPORT", active: false, createdAt: null, token: null, replacementAllowed: false });
    expect(state.KIOSK.active).toBe(false);
  });

  it("falls back to an older readable copy and keeps the newest date", async () => {
    mocks.tokens.findMany.mockResolvedValue([
      { type: "REPORT", createdAt: DECEMBER_1, tokenCiphertext: "unreadable" },
      { type: "REPORT", createdAt: NOVEMBER_1, tokenCiphertext: "sealed:older-token" },
    ]);
    expect((await getPlantQrState("plant-1")).REPORT).toMatchObject({
      createdAt: DECEMBER_1.toISOString(),
      token: "older-token",
    });
  });

  it("reads the replacement switch per type and only accepts true", async () => {
    mocks.tokens.findMany.mockResolvedValue([]);
    mocks.parameters.findUnique.mockResolvedValue({ valueJson: { REPORT: true, KIOSK: "yes" } });
    const state = await getPlantQrState("plant-1");
    expect(state.REPORT.replacementAllowed).toBe(true);
    expect(state.KIOSK.replacementAllowed).toBe(false);
    expect(mocks.parameters.findUnique).toHaveBeenCalledWith({ where: SWITCH_KEY });
  });

  it("switches replacement for one type and records the change in the audit", async () => {
    mocks.parameters.findUnique
      .mockResolvedValueOnce({ valueJson: { REPORT: false, KIOSK: true } })
      .mockResolvedValue({ valueJson: { REPORT: true, KIOSK: true } });
    mocks.tokens.findMany.mockResolvedValue([]);

    const state = await setPlantQrReplacement({ plantId: "plant-1", type: "REPORT", enabled: true, actorUserId: "admin-1" });

    expect(mocks.parameters.upsert).toHaveBeenCalledWith({
      where: SWITCH_KEY,
      create: { plantId: "plant-1", key: "PLANT_QR_REPLACEMENT", valueJson: { REPORT: true, KIOSK: true } },
      update: { valueJson: { REPORT: true, KIOSK: true } },
    });
    expect(mocks.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "PlantQrReplacement",
        entityId: "plant-1",
        action: "UPDATE",
        actorUserId: "admin-1",
        plantId: "plant-1",
        diffJson: { before: { REPORT: false }, after: { REPORT: true }, fieldsChanged: ["REPORT"] },
      }),
    });
    expect(state).toMatchObject({ type: "REPORT", replacementAllowed: true });
  });

  it("locks the plant row before reading the switch", async () => {
    mocks.parameters.findUnique.mockResolvedValue({ valueJson: { REPORT: false, KIOSK: false } });
    mocks.tokens.findMany.mockResolvedValue([]);

    await setPlantQrReplacement({ plantId: "plant-1", type: "KIOSK", enabled: true, actorUserId: "admin-1" });

    const [strings, plantId] = mocks.queryRaw.mock.calls[0];
    expect((strings as string[]).join("?")).toContain("FOR UPDATE");
    expect(plantId).toBe("plant-1");
    expect(mocks.queryRaw.mock.invocationCallOrder[0]).toBeLessThan(mocks.parameters.findUnique.mock.invocationCallOrder[0]);
  });
});
