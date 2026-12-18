import "dotenv/config";
import { Worker } from "bullmq";
import { logger } from "@/lib/logger";
import { env } from "@/lib/env";
import { startDemoResetScheduleOrExit } from "@/jobs/demo-reset-schedule";
import { getQueueConnection, QUEUE_NAMES } from "@/jobs/queues";
import { handleWeeklyDigest } from "@/jobs/handlers/weekly-digest";
import { handleMonthlyReport } from "@/jobs/handlers/monthly-report";
import { handleAnnualReport } from "@/jobs/handlers/annual-report";
import { handleOverdueActions } from "@/jobs/handlers/overdue-actions";
import { handleRepetitiveAlerts } from "@/jobs/handlers/repetitive-alerts";
import { handleSewoApprovedNotification, type SewoApprovedNotificationJob } from "@/jobs/handlers/sewo-approved-notification";
import { handleSewoSubmittedNotification, type SewoSubmittedNotificationJob } from "@/jobs/handlers/sewo-submitted-notification";
import { handleSewoRejectedNotification, type SewoRejectedNotificationJob } from "@/jobs/handlers/sewo-rejected-notification";
import { handleMasterDataTranslation, type MasterDataTranslationJob } from "@/jobs/handlers/master-data-translation";
import { handleCompetenceExpiry } from "@/jobs/handlers/competence-expiry";
import { handleFireEquipmentDueDates } from "@/jobs/handlers/fire-equipment-due-dates";
import { handleIncidentKnowledgeExtraction, type IncidentKnowledgeExtractionJob } from "@/jobs/handlers/incident-knowledge-extraction";
import { handleIncidentKnowledgeIndex, type IncidentKnowledgeIndexJob } from "@/jobs/handlers/incident-knowledge-index";
import type { SystemBackupJobData, SystemBackupJobResult } from "@/lib/backup/backup-jobs";
import { handleSystemBackup } from "@/jobs/handlers/system-backup";
import { handleIncidentKnowledgeSewoSync, type IncidentKnowledgeSewoSyncJob } from "@/jobs/handlers/incident-knowledge-sewo-sync";
import { handleLeaveRecalculation } from "@/jobs/handlers/leave-recalculation";
import { handleActionKnowledgeSync, type ActionKnowledgeJob } from "@/jobs/handlers/action-knowledge-sync";

const connection = getQueueConnection();
const scheduledReportQueues: ReadonlySet<string> = new Set([
  QUEUE_NAMES.DIGEST_WEEKLY,
  QUEUE_NAMES.REPORT_MONTHLY,
  QUEUE_NAMES.REPORT_ANNUAL,
]);
const skipDueScheduledReportJobsInDev = process.env.NODE_ENV !== "production";

const workerMap: [string, (data: unknown) => Promise<void>, number][] = [
  [QUEUE_NAMES.DIGEST_WEEKLY, () => handleWeeklyDigest(), 1],
  [QUEUE_NAMES.REPORT_MONTHLY, () => handleMonthlyReport(), 1],
  [QUEUE_NAMES.REPORT_ANNUAL, () => handleAnnualReport(), 1],
  [QUEUE_NAMES.ACTIONS_OVERDUE, (data) => handleOverdueActions(data as { plantId?: string }), 4],
  [QUEUE_NAMES.ALERTS_REPETITIVE, (data) => handleRepetitiveAlerts(data as { plantId: string }), 2],
  [QUEUE_NAMES.SEWO_APPROVED_NOTIFICATION, (data) => handleSewoApprovedNotification(data as SewoApprovedNotificationJob), 2],
  [QUEUE_NAMES.SEWO_SUBMITTED_NOTIFICATION, (data) => handleSewoSubmittedNotification(data as SewoSubmittedNotificationJob), 2],
  [QUEUE_NAMES.SEWO_REJECTED_NOTIFICATION, (data) => handleSewoRejectedNotification(data as SewoRejectedNotificationJob), 2],
  [QUEUE_NAMES.MASTER_DATA_TRANSLATION, (data) => handleMasterDataTranslation(data as MasterDataTranslationJob), 3],
  [QUEUE_NAMES.COMPETENCE_EXPIRY, (data) => handleCompetenceExpiry(data as { plantId: string }), 2],
  [QUEUE_NAMES.FIRE_EQUIPMENT_DUE_DATES, (data) => handleFireEquipmentDueDates(data as { plantId: string }), 2],
  [QUEUE_NAMES.INCIDENT_KNOWLEDGE_EXTRACTION, (data) => handleIncidentKnowledgeExtraction(data as IncidentKnowledgeExtractionJob), 1],
  [QUEUE_NAMES.INCIDENT_KNOWLEDGE_INDEX, (data) => handleIncidentKnowledgeIndex(data as IncidentKnowledgeIndexJob), 1],
  [QUEUE_NAMES.INCIDENT_KNOWLEDGE_SEWO_SYNC, (data) => handleIncidentKnowledgeSewoSync(data as IncidentKnowledgeSewoSyncJob), 1],
  [QUEUE_NAMES.LEAVE_RECALCULATION, (data) => handleLeaveRecalculation(data as { plantId: string }).then(() => undefined), 1],
  // Concurrency 1 keeps syncs of the same action in order (jobs have no fixed id, so duplicates can exist).
  [QUEUE_NAMES.ACTION_KNOWLEDGE_SYNC, (data) => handleActionKnowledgeSync(data as ActionKnowledgeJob), 1],
];

for (const [queueName, handler, concurrency] of workerMap) {
  const worker = new Worker(
    queueName,
    async (job) => {
      const scoped = logger.child({ jobId: job.id, queueName });
      if (skipDueScheduledReportJobsInDev && scheduledReportQueues.has(queueName) && job.id?.startsWith("repeat:")) {
        scoped.info("skipping due scheduled report job in development");
        return;
      }

      scoped.info("processing job");
      await handler(queueName === QUEUE_NAMES.INCIDENT_KNOWLEDGE_EXTRACTION
        ? {
            ...(job.data as IncidentKnowledgeExtractionJob),
            attemptsMade: job.attemptsMade,
            maxAttempts: job.opts.attempts ?? 1,
          }
        : queueName === QUEUE_NAMES.INCIDENT_KNOWLEDGE_INDEX
          ? {
              ...(job.data as IncidentKnowledgeIndexJob),
              attemptsMade: job.attemptsMade,
              maxAttempts: job.opts.attempts ?? 1,
            }
          : queueName === QUEUE_NAMES.INCIDENT_KNOWLEDGE_SEWO_SYNC
            ? job.data as IncidentKnowledgeSewoSyncJob
          : job.data);
      scoped.info("job done");
    },
    {
      connection,
      concurrency,
    },
  );

  worker.on("failed", (job, error) => {
    logger.error({ queueName, jobId: job?.id, err: error }, "job failed");
  });
}

if (env.DEMO_MODE) {
  // worker-demo: no backups (the backup bucket belongs to production), nightly demo reset instead.
  void startDemoResetScheduleOrExit(connection);
} else {
  // Backup/restore: one at a time, long-running, never retried automatically.
  const systemBackupWorker = new Worker<SystemBackupJobData, SystemBackupJobResult>(
    QUEUE_NAMES.SYSTEM_BACKUP,
    async (job) => {
      const scoped = logger.child({ jobId: job.id, queueName: QUEUE_NAMES.SYSTEM_BACKUP, kind: job.data.kind });
      scoped.info("processing backup job");
      const result = await handleSystemBackup(job);
      scoped.info("backup job done");
      return result;
    },
    { connection, concurrency: 1, lockDuration: 5 * 60_000, maxStalledCount: 0 },
  );
  systemBackupWorker.on("failed", (job, error) => {
    logger.error({ queueName: QUEUE_NAMES.SYSTEM_BACKUP, jobId: job?.id, err: error }, "job failed");
  });
}

logger.info("BullMQ workers started");
