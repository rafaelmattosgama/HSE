import { PlantAccessTokenType } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { DEMO_MODE: false },
  generateAccessTokenValue: vi.fn(),
  hashAccessToken: vi.fn(),
  tokens: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn(), count: vi.fn() },
  parameters: { findUnique: vi.fn(), upsert: vi.fn() },
  auditLog: { create: vi.fn() },
  queryRaw: vi.fn(),
  transaction: vi.fn(),
  logger: { warn: vi.fn() },
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/security", () => ({
  generateAccessTokenValue: mocks.generateAccessTokenValue,
  hashAccessToken: mocks.hashAccessToken,
}));
vi.mock("@/lib/plant-token-crypto", () => ({
  sealPlantToken: (token: string) => `sealed:${token}`,
  openPlantToken: () => null,
}));
vi.mock("@/lib/logger", () => ({ logger: mocks.logger }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    plantAccessToken: mocks.tokens,
    systemParameter: mocks.parameters,
    auditLog: mocks.auditLog,
    $transaction: mocks.transaction,
  },
}));

import {
  PlantQrDemoDisabledError,
  PlantQrReplacementLockedError,
  regeneratePlantToken,
  verifyPlantToken,
} from "@/lib/auth/plant-token";

const ACTIVE_REPORT = { plantId: "plant-1", type: "REPORT", isActive: true, revokedAt: null };
const CREATED_AT = new Date("2026-12-23T09:00:00.000Z");

function generate(type: PlantAccessTokenType = PlantAccessTokenType.REPORT) {
  return regeneratePlantToken({ plantId: "plant-1", type, actorUserId: "admin-1" });
}

describe("plant QR generation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.env.DEMO_MODE = false;
    mocks.generateAccessTokenValue.mockReturnValue("new-token");
    mocks.hashAccessToken.mockImplementation((token: string) => `hash:${token}`);
    mocks.tokens.count.mockResolvedValue(0);
    mocks.parameters.findUnique.mockResolvedValue(null);
    mocks.tokens.create.mockResolvedValue({ id: "token-1", createdAt: CREATED_AT });
    mocks.transaction.mockImplementation(async (callback) => callback({
      plantAccessToken: mocks.tokens,
      systemParameter: mocks.parameters,
      auditLog: mocks.auditLog,
      $queryRaw: mocks.queryRaw,
    }));
  });

  it("creates the plant's first QR with a sealed copy and revokes nothing", async () => {
    await expect(generate()).resolves.toEqual({ token: "new-token", createdAt: CREATED_AT, replaced: false });
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
    expect(mocks.parameters.upsert).not.toHaveBeenCalled();
    expect(mocks.tokens.create).toHaveBeenCalledWith({
      data: {
        plantId: "plant-1",
        type: "REPORT",
        tokenHash: "hash:new-token",
        tokenCiphertext: "sealed:new-token",
        createdBy: "admin-1",
        isActive: true,
      },
    });
    expect(mocks.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entityType: "PlantAccessToken", action: "CREATE" }),
    });
    expect(JSON.stringify(mocks.auditLog.create.mock.calls)).not.toContain("new-token");
  });

  it("never touches a protected QR", async () => {
    mocks.tokens.count.mockResolvedValue(1);
    await expect(generate()).rejects.toBeInstanceOf(PlantQrReplacementLockedError);
    expect(mocks.tokens.count).toHaveBeenCalledWith({ where: ACTIVE_REPORT });
    expect(mocks.generateAccessTokenValue).not.toHaveBeenCalled();
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
    expect(mocks.tokens.create).not.toHaveBeenCalled();
    expect(mocks.parameters.upsert).not.toHaveBeenCalled();
    expect(mocks.auditLog.create).not.toHaveBeenCalled();
  });

  it("replaces the QR when the plant allowed it, then turns the switch off", async () => {
    mocks.tokens.count.mockResolvedValue(1);
    mocks.parameters.findUnique.mockResolvedValue({ valueJson: { REPORT: true, KIOSK: true } });
    await expect(generate()).resolves.toMatchObject({ token: "new-token", replaced: true });
    expect(mocks.tokens.updateMany).toHaveBeenCalledWith({
      where: ACTIVE_REPORT,
      data: { isActive: false, revokedAt: expect.any(Date) },
    });
    expect(mocks.parameters.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { valueJson: { REPORT: false, KIOSK: true } },
    }));
    expect(mocks.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "REGENERATE" }) });
  });

  it("turns a leftover switch off when it creates the plant's first QR", async () => {
    mocks.parameters.findUnique.mockResolvedValue({ valueJson: { REPORT: true, KIOSK: true } });
    await expect(generate()).resolves.toMatchObject({ token: "new-token", replaced: false });
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
    expect(mocks.tokens.create).toHaveBeenCalled();
    expect(mocks.parameters.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { valueJson: { REPORT: false, KIOSK: true } },
    }));
  });

  it("locks the plant row before reading its tokens", async () => {
    await generate();
    const [strings, plantId] = mocks.queryRaw.mock.calls[0];
    expect((strings as string[]).join("?")).toContain("FOR UPDATE");
    expect(plantId).toBe("plant-1");
    expect(mocks.queryRaw.mock.invocationCallOrder[0]).toBeLessThan(mocks.tokens.count.mock.invocationCallOrder[0]);
  });

  it("blocks the report QR in demo mode while the kiosk follows the normal rule", async () => {
    mocks.env.DEMO_MODE = true;
    await expect(generate(PlantAccessTokenType.REPORT)).rejects.toBeInstanceOf(PlantQrDemoDisabledError);
    expect(mocks.transaction).not.toHaveBeenCalled();
    await expect(generate(PlantAccessTokenType.KIOSK)).resolves.toMatchObject({ replaced: false });
  });
});

describe("plant QR token check", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.hashAccessToken.mockImplementation((token: string) => `hash:${token}`);
  });

  it("checks one or several types in a single lookup", async () => {
    mocks.tokens.findFirst.mockResolvedValue(null);
    expect(await verifyPlantToken({
      plantId: "plant-1",
      type: [PlantAccessTokenType.REPORT, PlantAccessTokenType.KIOSK],
      token: "any",
    })).toBeNull();
    expect(mocks.tokens.findFirst).toHaveBeenCalledWith({
      where: { plantId: "plant-1", type: { in: ["REPORT", "KIOSK"] }, tokenHash: "hash:any", isActive: true, revokedAt: null },
    });
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
  });

  it("keeps a sealed copy of a valid token the server did not know yet", async () => {
    const record = { id: "token-1", tokenCiphertext: null };
    mocks.tokens.findFirst.mockResolvedValue(record);
    expect(await verifyPlantToken({
      plantId: "plant-1", type: PlantAccessTokenType.REPORT, token: "posted-token", rememberValue: true,
    })).toBe(record);
    expect(mocks.tokens.updateMany).toHaveBeenCalledWith({
      where: { id: "token-1", tokenCiphertext: null },
      data: { tokenCiphertext: "sealed:posted-token" },
    });
  });

  it.each([
    { record: { id: "token-1", tokenCiphertext: "sealed:known" }, rememberValue: true },
    { record: { id: "token-1", tokenCiphertext: null }, rememberValue: undefined },
  ])("writes nothing when a copy exists or nobody asked for one (rememberValue: $rememberValue)", async ({ record, rememberValue }) => {
    mocks.tokens.findFirst.mockResolvedValue(record);
    await verifyPlantToken({ plantId: "plant-1", type: PlantAccessTokenType.REPORT, token: "posted-token", rememberValue });
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
  });

  it("never fails the caller when the copy cannot be stored", async () => {
    const record = { id: "token-1", tokenCiphertext: null };
    mocks.tokens.findFirst.mockResolvedValue(record);
    mocks.tokens.updateMany.mockRejectedValue(new Error("database unavailable"));
    expect(await verifyPlantToken({
      plantId: "plant-1", type: PlantAccessTokenType.REPORT, token: "posted-token", rememberValue: true,
    })).toBe(record);
    expect(mocks.logger.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.logger.warn.mock.calls)).not.toContain("posted-token");
  });
});
