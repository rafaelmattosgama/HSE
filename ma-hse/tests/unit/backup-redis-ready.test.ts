import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("ioredis", () => ({
  default: function FakeRedis() {
    return holder.client;
  },
}));

function fakeClient(status: string) {
  const client = new EventEmitter() as EventEmitter & { status: string };
  client.status = status;
  return client;
}

beforeEach(() => {
  vi.resetModules();
});

describe("getReadyBackupRedis", () => {
  it("returns immediately when the client is ready", async () => {
    holder.client = fakeClient("ready");
    const { getReadyBackupRedis: fresh } = await import("@/lib/backup/redis");
    expect(await fresh()).toBe(holder.client);
  });

  it("waits for the ready event", async () => {
    const client = fakeClient("connecting");
    holder.client = client;
    const { getReadyBackupRedis: fresh } = await import("@/lib/backup/redis");
    const pending = fresh();
    setTimeout(() => client.emit("ready"), 10);
    expect(await pending).toBe(client);
  });

  it("fails with a coded error on timeout", async () => {
    holder.client = fakeClient("connecting");
    const { getReadyBackupRedis: fresh } = await import("@/lib/backup/redis");
    await expect(fresh(30)).rejects.toMatchObject({ code: "BACKUP_REDIS_UNAVAILABLE" });
  });
});
