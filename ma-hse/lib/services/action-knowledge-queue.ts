import type { JobsOptions } from "bullmq";
import { logger } from "@/lib/logger";

const JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: true,
  removeOnFail: 500,
} as const;

export const ACTION_KNOWLEDGE_ENQUEUE_TIMEOUT_MS = 750;

export function buildActionKnowledgeJobs(actionIds: string[]) {
  return [...new Set(actionIds)].map((actionId) => ({
    name: "sync-action",
    data: { actionId },
    // No fixed jobId: BullMQ ignores a new job whose id is still active, which would lose an edit
    // made while the same action syncs. Duplicate syncs are harmless (hash check, guarded update).
    opts: { ...JOB_OPTIONS } satisfies JobsOptions,
  }));
}

/** Requests a knowledge sync for these actions. Never throws: user operations must not fail on the queue. */
export async function enqueueActionKnowledgeSync(actionIds: string[]) {
  if (!actionIds.length) return;
  // While Redis is down ioredis (maxRetriesPerRequest: null) never settles addBulk; bound the wait so the
  // user operation is not blocked. The command stays in the offline queue and the daily reconcile heals the rest.
  const enqueue = (async () => {
    try {
      const { actionKnowledgeSyncQueue } = await import("@/jobs/queues");
      await actionKnowledgeSyncQueue.addBulk(buildActionKnowledgeJobs(actionIds));
    } catch (error) {
      logger.warn({ err: error, count: actionIds.length }, "action_knowledge_sync_enqueue_failed");
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ACTION_KNOWLEDGE_ENQUEUE_TIMEOUT_MS);
  });
  try {
    const winner = await Promise.race([enqueue.then(() => "done" as const), timeout]);
    if (winner === "timeout") logger.warn({ count: actionIds.length }, "action_knowledge_sync_enqueue_timeout");
  } finally {
    if (timer) clearTimeout(timer);
  }
}
