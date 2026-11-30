import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/backup/maintenance");
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const store = vi.hoisted(() => new Map<string, string>());
const redis = vi.hoisted(() => ({
  failing: false,
  hanging: false,
  set: vi.fn(async (key: string, value: string) => { store.set(key, value); return "OK"; }),
  expire: vi.fn(async () => 1),
  del: vi.fn(async (key: string) => { store.delete(key); return 1; }),
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  exists: vi.fn(async (key: string) => {
    if (redis.failing) throw new Error("down");
    if (redis.hanging) return new Promise<number>(() => undefined);
    return store.has(key) ? 1 : 0;
  }),
}));
const ready = vi.hoisted(() => ({ calls: 0, failures: 0 }));
vi.mock("@/lib/backup/redis", () => ({
  getBackupRedis: () => redis,
  getReadyBackupRedis: async () => {
    ready.calls += 1;
    if (ready.failures > 0) {
      ready.failures -= 1;
      throw Object.assign(new Error("Redis indisponível."), { code: "BACKUP_REDIS_UNAVAILABLE" });
    }
    return redis;
  },
}));

import { isMaintenanceActive, readMaintenance, resetMaintenanceCache, startMaintenance, stopMaintenance } from "@/lib/backup/maintenance";

beforeEach(() => {
  store.clear(); redis.failing = false; redis.hanging = false; resetMaintenanceCache();
  ready.calls = 0; ready.failures = 0;
  redis.del.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("maintenance mode", () => {
  it("starts and stops maintenance", async () => {
    await startMaintenance({ jobId: "7", actorUserId: "u1", startedAt: "2026-11-24T10:00:00.000Z" });
    expect(await isMaintenanceActive()).toBe(true);
    expect(await readMaintenance()).toMatchObject({ jobId: "7" });
    expect(redis.set).toHaveBeenCalledWith("maxsafety:maintenance", expect.any(String), "EX", 7200);
    await stopMaintenance();
    expect(await isMaintenanceActive()).toBe(false);
  });

  it("caches the check for 5 seconds", async () => {
    expect(await isMaintenanceActive(1_000)).toBe(false);
    store.set("maxsafety:maintenance", "{}");
    expect(await isMaintenanceActive(5_000)).toBe(false);
    expect(await isMaintenanceActive(6_500)).toBe(true);
  });

  it("fails open when Redis is unreachable", async () => {
    redis.failing = true;
    expect(await isMaintenanceActive()).toBe(false);
  });

  it("fails open when Redis does not answer within 300 ms", async () => {
    redis.hanging = true;
    store.set("maxsafety:maintenance", "{}");
    const started = Date.now();
    expect(await isMaintenanceActive()).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it("waits for a ready Redis connection to start and stop maintenance", async () => {
    await startMaintenance({ jobId: "7", actorUserId: "u1", startedAt: "2026-11-24T10:00:00.000Z" });
    await stopMaintenance();
    expect(ready.calls).toBe(2);
  });

  it("retries stopping maintenance with backoff before giving up", async () => {
    vi.useFakeTimers();
    store.set("maxsafety:maintenance", "{}");
    ready.failures = 3;
    const stopped = stopMaintenance();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(stopped).resolves.toBeUndefined();
    expect(ready.calls).toBe(4);
    expect(store.has("maxsafety:maintenance")).toBe(false);
  });

  it("throws after 4 failed attempts to stop maintenance", async () => {
    vi.useFakeTimers();
    ready.failures = 10;
    const stopped = stopMaintenance();
    const outcome = stopped.then(() => "resolved", (error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(ready.calls).toBeLessThan(4);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await outcome).toMatch(/Redis/);
    expect(ready.calls).toBe(4);
    expect(redis.del).not.toHaveBeenCalled();
  });
});
