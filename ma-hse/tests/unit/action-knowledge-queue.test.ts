import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/services/action-knowledge-queue");

const mocks = vi.hoisted(() => ({ addBulk: vi.fn(), warn: vi.fn() }));
vi.mock("@/jobs/queues", () => ({ actionKnowledgeSyncQueue: { addBulk: mocks.addBulk } }));
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.warn, info: vi.fn(), error: vi.fn() } }));

import { ACTION_KNOWLEDGE_ENQUEUE_TIMEOUT_MS, buildActionKnowledgeJobs, enqueueActionKnowledgeSync } from "@/lib/services/action-knowledge-queue";

beforeEach(() => vi.clearAllMocks());

describe("action knowledge queue", () => {
  it("builds deduplicated jobs with the agreed options", () => {
    expect(buildActionKnowledgeJobs(["a1", "a1", "a2"])).toEqual([
      { name: "sync-action", data: { actionId: "a1" }, opts: { attempts: 3, backoff: { type: "exponential", delay: 5_000 }, removeOnComplete: true, removeOnFail: 500 } },
      { name: "sync-action", data: { actionId: "a2" }, opts: { attempts: 3, backoff: { type: "exponential", delay: 5_000 }, removeOnComplete: true, removeOnFail: 500 } },
    ]);
  });

  it("enqueues and ignores an empty list", async () => {
    await enqueueActionKnowledgeSync([]);
    expect(mocks.addBulk).not.toHaveBeenCalled();
    await enqueueActionKnowledgeSync(["a1"]);
    expect(mocks.addBulk).toHaveBeenCalledTimes(1);
  });

  it("never throws when the queue fails", async () => {
    mocks.addBulk.mockRejectedValue(new Error("redis down"));
    await expect(enqueueActionKnowledgeSync(["a1"])).resolves.toBeUndefined();
    expect(mocks.warn).toHaveBeenCalled();
  });

  it("stops waiting for a never-settling queue after the timeout and warns", async () => {
    vi.useFakeTimers();
    try {
      mocks.addBulk.mockReturnValue(new Promise(() => {}));
      let settled = false;
      const promise = enqueueActionKnowledgeSync(["a1"]).then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(ACTION_KNOWLEDGE_ENQUEUE_TIMEOUT_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await promise;
      expect(settled).toBe(true);
      expect(mocks.warn).toHaveBeenCalledWith({ count: 1 }, "action_knowledge_sync_enqueue_timeout");
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the timer when the enqueue settles first", async () => {
    vi.useFakeTimers();
    try {
      mocks.addBulk.mockResolvedValue(undefined);
      await enqueueActionKnowledgeSync(["a1"]);
      expect(vi.getTimerCount()).toBe(0);
      expect(mocks.warn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
