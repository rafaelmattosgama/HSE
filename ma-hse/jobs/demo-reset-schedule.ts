// worker-demo only: resets the shared demo every night (spec §5).
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { DemoResetInProgressError, runDemoReset } from "@/lib/demo-reset";
import { logger } from "@/lib/logger";

export const DEMO_RESET_QUEUE = "demo-reset";
export const DEMO_RESET_SCHEDULER_ID = "demo-reset-nightly";
export const DEMO_RESET_CRON = "0 3 * * *";
export const DEMO_RESET_TZ = "Europe/Lisbon";

export async function startDemoResetSchedule(connection: ConnectionOptions) {
  const queue = new Queue(DEMO_RESET_QUEUE, { connection });
  await queue.upsertJobScheduler(
    DEMO_RESET_SCHEDULER_ID,
    { pattern: DEMO_RESET_CRON, tz: DEMO_RESET_TZ },
    // One job a night: keep a short history, like the other scheduled jobs.
    { name: "demo-reset", data: {}, opts: { removeOnComplete: 100, removeOnFail: 500 } },
  );
  const worker = new Worker(
    DEMO_RESET_QUEUE,
    async () => {
      try {
        await runDemoReset("scheduler");
      } catch (error) {
        if (error instanceof DemoResetInProgressError) return;
        throw error;
      }
    },
    { connection, concurrency: 1, lockDuration: 10 * 60_000 },
  );
  worker.on("failed", (job, error) => logger.error({ queueName: DEMO_RESET_QUEUE, jobId: job?.id, err: error }, "job failed"));
  logger.info("demo reset schedule started");
}

/**
 * Boot of worker-demo (jobs/worker.ts): without the schedule the nightly reset would be lost
 * silently, so the process exits and the container restart policy (unless-stopped) tries again.
 */
export async function startDemoResetScheduleOrExit(
  connection: ConnectionOptions,
  exit: (code: number) => void = (code) => process.exit(code),
) {
  try {
    await startDemoResetSchedule(connection);
  } catch (error) {
    logger.error({ err: error }, "demo reset schedule failed");
    exit(1);
  }
}
