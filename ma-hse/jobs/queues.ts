import { Queue } from "bullmq";
import IORedis from "ioredis";
import { env } from "@/lib/env";

const connection = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

export const QUEUE_NAMES = {
  DIGEST_WEEKLY: "digest-weekly",
  REPORT_MONTHLY: "report-monthly",
  REPORT_ANNUAL: "report-annual",
  ACTIONS_OVERDUE: "actions-overdue",
  ALERTS_REPETITIVE: "alerts-repetitive",
  SEWO_APPROVED_NOTIFICATION: "sewo-approved-notification",
  SEWO_SUBMITTED_NOTIFICATION: "sewo-submitted-notification",
  SEWO_REJECTED_NOTIFICATION: "sewo-rejected-notification",
  MASTER_DATA_TRANSLATION: "master-data-translation",
  COMPETENCE_EXPIRY: "competence-expiry",
  FIRE_EQUIPMENT_DUE_DATES: "fire-equipment-due-dates",
  INCIDENT_KNOWLEDGE_EXTRACTION: "incident-knowledge-extraction",
  INCIDENT_KNOWLEDGE_INDEX: "incident-knowledge-index",
  INCIDENT_KNOWLEDGE_SEWO_SYNC: "incident-knowledge-sewo-sync",
  LEAVE_RECALCULATION: "leave-recalculation",
  ACTION_KNOWLEDGE_SYNC: "action-knowledge-sync",
  SYSTEM_BACKUP: "system-backup",
} as const;

export const digestWeeklyQueue = new Queue(QUEUE_NAMES.DIGEST_WEEKLY, { connection });
export const reportMonthlyQueue = new Queue(QUEUE_NAMES.REPORT_MONTHLY, { connection });
export const reportAnnualQueue = new Queue(QUEUE_NAMES.REPORT_ANNUAL, { connection });
export const actionsOverdueQueue = new Queue(QUEUE_NAMES.ACTIONS_OVERDUE, { connection });
export const alertsRepetitiveQueue = new Queue(QUEUE_NAMES.ALERTS_REPETITIVE, { connection });
export const sewoApprovedNotificationQueue = new Queue(QUEUE_NAMES.SEWO_APPROVED_NOTIFICATION, { connection });
export const sewoSubmittedNotificationQueue = new Queue(QUEUE_NAMES.SEWO_SUBMITTED_NOTIFICATION, { connection });
export const sewoRejectedNotificationQueue = new Queue(QUEUE_NAMES.SEWO_REJECTED_NOTIFICATION, { connection });
export const masterDataTranslationQueue = new Queue(QUEUE_NAMES.MASTER_DATA_TRANSLATION, { connection });
export const competenceExpiryQueue = new Queue(QUEUE_NAMES.COMPETENCE_EXPIRY, { connection });
export const fireEquipmentDueDatesQueue = new Queue(QUEUE_NAMES.FIRE_EQUIPMENT_DUE_DATES, { connection });
export const incidentKnowledgeExtractionQueue = new Queue(QUEUE_NAMES.INCIDENT_KNOWLEDGE_EXTRACTION, { connection });
export const incidentKnowledgeIndexQueue = new Queue(QUEUE_NAMES.INCIDENT_KNOWLEDGE_INDEX, { connection });
export const incidentKnowledgeSewoSyncQueue = new Queue(QUEUE_NAMES.INCIDENT_KNOWLEDGE_SEWO_SYNC, { connection });
export const leaveRecalculationQueue = new Queue(QUEUE_NAMES.LEAVE_RECALCULATION, { connection });
export const actionKnowledgeSyncQueue = new Queue(QUEUE_NAMES.ACTION_KNOWLEDGE_SYNC, { connection });

export const systemBackupQueue = new Queue(QUEUE_NAMES.SYSTEM_BACKUP, { connection });

/** Every application queue except system-backup (cleared after a restore). */
export const APP_QUEUES = [
  digestWeeklyQueue,
  reportMonthlyQueue,
  reportAnnualQueue,
  actionsOverdueQueue,
  alertsRepetitiveQueue,
  sewoApprovedNotificationQueue,
  sewoSubmittedNotificationQueue,
  sewoRejectedNotificationQueue,
  masterDataTranslationQueue,
  competenceExpiryQueue,
  fireEquipmentDueDatesQueue,
  incidentKnowledgeExtractionQueue,
  incidentKnowledgeIndexQueue,
  incidentKnowledgeSewoSyncQueue,
  leaveRecalculationQueue,
  actionKnowledgeSyncQueue,
];

export function getQueueConnection() {
  return connection;
}
