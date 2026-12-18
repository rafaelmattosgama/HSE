import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  mark: vi.fn(async () => undefined),
  finish: vi.fn(async () => undefined),
  seed: vi.fn(async () => undefined),
  currentDb: { value: "ehs_demo" },
  redisDb: { value: 1 },
  keys: [] as string[],
  deleted: [] as string[],
  executed: [] as string[],
  s3: vi.fn(async (command: { constructor: { name: string } }) =>
    command.constructor.name === "ListObjectsV2Command" ? { Contents: [{ Key: "a.pdf" }], IsTruncated: false } : {}),
}));

vi.mock("@/lib/env", () => ({
  env: {
    DEMO_MODE: true, NODE_ENV: "test", NEXTAUTH_SECRET: "test-secret-1234567890",
    DATABASE_URL: "postgresql://ehs:pw@postgres:5432/ehs_demo", REDIS_URL: "redis://redis:6379/1",
    S3_BUCKET: "ehs-demo-attachments", S3_BACKUP_BUCKET: "ehs-demo-backups", S3_ENDPOINT: "http://minio:9000",
    S3_REGION: "us-east-1", S3_FORCE_PATH_STYLE: true, S3_ACCESS_KEY: "a", S3_SECRET_KEY: "b", AGENT_MOCK_MODE: true,
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/demo-mode", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/demo-mode")>()), isDemoMode: () => true }));
vi.mock("@/lib/demo-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/demo-state")>()),
  acquireDemoResetLock: mocks.lock, markDemoResetting: mocks.mark, finishDemoReset: mocks.finish,
}));
vi.mock("@/lib/backup/redis", () => ({
  getReadyBackupRedis: vi.fn(async () => ({
    options: { db: mocks.redisDb.value },
    scan: vi.fn(async () => ["0", mocks.keys]),
    del: vi.fn(async (...keys: string[]) => { mocks.deleted.push(...keys); }),
  })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) =>
      strings.join("").includes("current_database") ? [{ name: mocks.currentDb.value }] : [{ tablename: "Plant" }, { tablename: "User" }]),
    $executeRawUnsafe: vi.fn(async (sql: string) => { mocks.executed.push(sql); }),
  },
}));
// Constructors are mocked with classes (a vi.fn arrow function cannot be called with new).
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class S3Client { send = mocks.s3; destroy = vi.fn(); },
  ListObjectsV2Command: class ListObjectsV2Command { constructor(public input: unknown) {} },
  DeleteObjectsCommand: class DeleteObjectsCommand { constructor(public input: unknown) {} },
}));
vi.mock("@/prisma/demo-seed", () => ({ seedDemo: mocks.seed }));

import { DemoResetInProgressError, isPreservedDemoRedisKey, runDemoReset } from "@/lib/demo-reset";
import { logger } from "@/lib/logger";

beforeEach(() => {
  mocks.lock.mockReset().mockResolvedValue(true);
  mocks.finish.mockClear();
  mocks.seed.mockClear();
  mocks.s3.mockClear();
  mocks.currentDb.value = "ehs_demo";
  mocks.redisDb.value = 1;
  mocks.keys = ["bull:sewo-approved-notification:1", "bull:demo-reset:repeat", "maxsafety:demo:reset-lock", "rate:login:x"];
  mocks.deleted = [];
  mocks.executed = [];
});

describe("demo reset", () => {
  it("keeps the lock, the flag and the nightly schedule in Redis", () => {
    expect(isPreservedDemoRedisKey("maxsafety:demo:reset-lock")).toBe(true);
    expect(isPreservedDemoRedisKey("maxsafety:demo:resetting")).toBe(true);
    expect(isPreservedDemoRedisKey("bull:demo-reset:repeat:x")).toBe(true);
    expect(isPreservedDemoRedisKey("bull:sewo-approved-notification:1")).toBe(false);
  });

  it("refuses a second reset while one is running", async () => {
    mocks.lock.mockResolvedValue(false);
    await expect(runDemoReset("u1")).rejects.toBeInstanceOf(DemoResetInProgressError);
    expect(mocks.seed).not.toHaveBeenCalled();
  });

  it("releases the lock when the demo cannot be marked as resetting", async () => {
    mocks.mark.mockRejectedValueOnce(new Error("redis down"));
    await expect(runDemoReset("u1")).rejects.toThrow("redis down");
    expect(mocks.finish).toHaveBeenCalledTimes(1);
    expect(mocks.seed).not.toHaveBeenCalled();
  });

  it("warns when a reset gets close to the TTL of the resetting flag", async () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      await runDemoReset("u1");
      expect(logger.warn).not.toHaveBeenCalledWith(expect.anything(), "demo_reset_slow");
      mocks.seed.mockImplementationOnce(async () => {
        now += 250_000;
      });
      await runDemoReset("u1");
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 250_000 }), "demo_reset_slow");
    } finally {
      clock.mockRestore();
    }
  });

  it("empties the demo database, Redis keys and bucket, then reseeds and unlocks", async () => {
    await runDemoReset("u1");
    expect(mocks.executed[0]).toBe('TRUNCATE "public"."Plant", "public"."User" RESTART IDENTITY CASCADE');
    expect(mocks.deleted).toEqual(["bull:sewo-approved-notification:1", "rate:login:x"]);
    expect(mocks.s3).toHaveBeenCalledTimes(2);
    expect(mocks.seed).toHaveBeenCalledTimes(1);
    expect(mocks.finish).toHaveBeenCalledTimes(1);
  });

  it("refuses when connected to another database, and still unlocks", async () => {
    mocks.currentDb.value = "ehs";
    await expect(runDemoReset("u1")).rejects.toThrow(/ehs_demo/);
    expect(mocks.executed).toEqual([]);
    expect(mocks.seed).not.toHaveBeenCalled();
    expect(mocks.finish).toHaveBeenCalledTimes(1);
  });

  it("refuses when Redis is not the demo database", async () => {
    mocks.redisDb.value = 0;
    await expect(runDemoReset("u1")).rejects.toThrow(/Redis/);
    expect(mocks.deleted).toEqual([]);
  });
});
