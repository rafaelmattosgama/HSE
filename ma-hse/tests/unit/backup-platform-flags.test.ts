import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/backup/platform-flags");

const rows = vi.hoisted(() => new Map<string, { id: string; valueJson: unknown }>());
const prismaMock = vi.hoisted(() => ({
  systemParameter: {
    findFirst: vi.fn(async ({ where }: { where: { key: string } }) => rows.get(where.key) ?? null),
    create: vi.fn(async ({ data }: { data: { key: string; valueJson: unknown } }) => { rows.set(data.key, { id: data.key, valueJson: data.valueJson }); }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { valueJson: unknown } }) => { rows.set(where.id, { id: where.id, valueJson: data.valueJson }); }),
    deleteMany: vi.fn(async ({ where }: { where: { key: string } }) => { rows.delete(where.key); }),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import {
  disableOutboundEmail,
  enableOutboundEmail,
  getOutboundEmailBlock,
  getSessionsValidAfter,
  invalidateAllSessions,
  resetPlatformFlagCache,
} from "@/lib/backup/platform-flags";

beforeEach(() => { rows.clear(); resetPlatformFlagCache(); });

describe("platform flags", () => {
  it("stores the session cut-off and reads it back in ms", async () => {
    expect(await getSessionsValidAfter()).toBeNull();
    resetPlatformFlagCache();
    await invalidateAllSessions(new Date("2026-11-24T10:00:00.000Z"));
    expect(await getSessionsValidAfter()).toBe(Date.parse("2026-11-24T10:00:00.000Z"));
    await invalidateAllSessions(new Date("2026-11-25T10:00:00.000Z"));
    expect(prismaMock.systemParameter.update).toHaveBeenCalled();
  });

  it("disables and re-enables outbound email", async () => {
    expect(await getOutboundEmailBlock()).toBeNull();
    await disableOutboundEmail("restore", new Date("2026-11-24T10:00:00.000Z"));
    expect(await getOutboundEmailBlock()).toEqual({ reason: "restore", at: "2026-11-24T10:00:00.000Z" });
    await enableOutboundEmail();
    expect(await getOutboundEmailBlock()).toBeNull();
  });
});
