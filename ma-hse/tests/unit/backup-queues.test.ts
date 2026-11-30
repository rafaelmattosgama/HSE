import { describe, expect, it, vi } from "vitest";

vi.mock("ioredis", () => ({ default: function FakeRedis() { return {}; } }));
vi.mock("bullmq", () => ({
  Queue: function FakeQueue(this: { name: string }, name: string) {
    if (typeof name !== "string" || !name) throw new Error("Queue name is required");
    this.name = name;
  },
}));

import { APP_QUEUES, QUEUE_NAMES, systemBackupQueue } from "@/jobs/queues";

describe("queues module", () => {
  it("defines the system-backup queue name and queue", () => {
    expect(QUEUE_NAMES.SYSTEM_BACKUP).toBe("system-backup");
    expect((systemBackupQueue as unknown as { name: string }).name).toBe("system-backup");
  });

  it("keeps the backup queue out of APP_QUEUES", () => {
    expect(APP_QUEUES).not.toContain(systemBackupQueue);
    expect(APP_QUEUES.length).toBe(Object.keys(QUEUE_NAMES).length - 1);
  });
});
