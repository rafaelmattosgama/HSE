import { beforeEach, describe, expect, it, vi } from "vitest";

const redis = vi.hoisted(() => ({ exists: vi.fn(), set: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/backup/redis", () => ({ getReadyBackupRedis: vi.fn(async () => redis) }));

import { DEMO_RESET_LOCK_KEY, DEMO_RESETTING_KEY, acquireDemoResetLock, finishDemoReset, isDemoResetting, markDemoResetting } from "@/lib/demo-state";

beforeEach(() => {
  redis.exists.mockReset();
  redis.set.mockReset();
  redis.del.mockReset();
});

describe("demo state", () => {
  it("reads the resetting flag", async () => {
    redis.exists.mockResolvedValue(1);
    expect(await isDemoResetting()).toBe(true);
    redis.exists.mockResolvedValue(0);
    expect(await isDemoResetting()).toBe(false);
    expect(redis.exists).toHaveBeenCalledWith(DEMO_RESETTING_KEY);
  });

  it("takes the reset lock only once", async () => {
    redis.set.mockResolvedValueOnce("OK").mockResolvedValueOnce(null);
    expect(await acquireDemoResetLock("user-1")).toBe(true);
    expect(await acquireDemoResetLock("user-2")).toBe(false);
    expect(redis.set).toHaveBeenCalledWith(DEMO_RESET_LOCK_KEY, "user-1", "EX", 600, "NX");
  });

  it("marks and clears the reset", async () => {
    await markDemoResetting();
    expect(redis.set).toHaveBeenCalledWith(DEMO_RESETTING_KEY, "1", "EX", 300);
    await finishDemoReset();
    expect(redis.del).toHaveBeenCalledWith(DEMO_RESETTING_KEY, DEMO_RESET_LOCK_KEY);
  });
});
