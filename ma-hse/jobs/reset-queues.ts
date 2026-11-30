import { APP_QUEUES } from "@/jobs/queues";
import { logger } from "@/lib/logger";

const isScheduler = (job: { id?: string }) => String(job.id ?? "").startsWith("repeat:");

/**
 * After a restore, queued jobs point at the old data: remove waiting and one-off
 * delayed jobs one by one, and drop failed ones. Scheduler jobs (ids starting
 * with "repeat:") stay.
 */
export async function resetQueuesAfterRestore() {
  for (const queue of APP_QUEUES) {
    const pending = [...(await queue.getWaiting()), ...(await queue.getDelayed())];
    for (const job of pending) {
      if (isScheduler(job)) continue;
      try {
        await job.remove();
      } catch (error) {
        // A locked or already-gone job (another worker took it) must not fail a restore that already swapped.
        const message = error instanceof Error ? error.message : String(error);
        if (!/not exist|missing|locked|could not remove/i.test(message)) {
          logger.warn({ queue: queue.name, jobId: job.id, err: error }, "reset_queue_remove_failed");
        }
      }
    }
    await queue.clean(0, 10_000, "failed");
  }
}
