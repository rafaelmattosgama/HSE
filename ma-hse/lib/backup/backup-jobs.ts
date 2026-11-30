import { randomUUID } from "node:crypto";
import type { Job } from "bullmq";
import { systemBackupQueue } from "@/jobs/queues";
import { BackupError } from "@/lib/backup/errors";
import type { BackupProgress } from "@/lib/backup/export-service";
import { sealBackupSecret } from "@/lib/backup/job-secret";
import { getReadyBackupRedis } from "@/lib/backup/redis";

export type SystemBackupJobData =
  | { kind: "export"; actorUserId: string; actorEmail: string | null; sealedPassword: string | null }
  | { kind: "restore"; actorUserId: string; actorEmail: string | null; uploadId: string; sealedPassword: string | null };

export type SystemBackupJobResult =
  | { kind: "export"; fileName: string; size: number }
  | { kind: "restore"; backupCreatedAt: string; sourceEnvironment: string; preRestoreSize: number };

export type BackupJobView = {
  id: string;
  kind: "export" | "restore";
  state: string;
  progress: BackupProgress | null;
  result: SystemBackupJobResult | null;
  errorCode: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
};

type BackupJob = Job<SystemBackupJobData, SystemBackupJobResult>;

export const SYSTEM_BACKUP_JOB_OPTIONS = {
  attempts: 1,
  removeOnComplete: { age: 7 * 24 * 3600 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

const BACKUP_LOCK_KEY = "maxsafety:backup-lock";
const BACKUP_LOCK_SECONDS = 30;
const LATEST_JOB_MAX_AGE_MS = 24 * 3600 * 1000;
// BullMQ's own reasons when a worker died mid-job (stalled / restarted too often); they carry no "<CODE>: " prefix.
const INTERRUPTED_REASON = /stalled more than allowable limit|started more than allowable limit/i;
const RELEASE_LOCK_SCRIPT = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

export async function findActiveBackupJob(): Promise<BackupJob | null> {
  const jobs = await systemBackupQueue.getJobs(["active", "waiting", "delayed", "prioritized"], 0, 0);
  return (jobs[0] as BackupJob | undefined) ?? null;
}

type EnqueueInput =
  | { kind: "export"; actorUserId: string; actorEmail: string | null; password: string }
  | { kind: "restore"; actorUserId: string; actorEmail: string | null; uploadId: string; password: string };

const busy = () => new BackupError("BACKUP_BUSY", "Já existe um backup ou uma reposição em curso.");

export async function enqueueBackupJob(input: EnqueueInput) {
  // The lock closes the gap between "no active job" and "job added" for concurrent requests.
  const redis = await getReadyBackupRedis();
  const token = randomUUID();
  const acquired = await redis.set(BACKUP_LOCK_KEY, token, "EX", BACKUP_LOCK_SECONDS, "NX");
  if (acquired !== "OK") throw busy();
  try {
    if (await findActiveBackupJob()) throw busy();
    const { password, ...rest } = input;
    const data = { ...rest, sealedPassword: sealBackupSecret(password) } as SystemBackupJobData;
    const job = await systemBackupQueue.add(input.kind, data, SYSTEM_BACKUP_JOB_OPTIONS);
    return String(job.id);
  } finally {
    await redis.eval(RELEASE_LOCK_SCRIPT, 1, BACKUP_LOCK_KEY, token).catch(() => undefined);
  }
}

export async function getBackupJob(id: string): Promise<BackupJob | null> {
  return ((await systemBackupQueue.getJob(id)) as BackupJob | undefined) ?? null;
}

export async function describeBackupJob(job: BackupJob): Promise<BackupJobView> {
  const state = await job.getState();
  const failed = state === "failed" ? job.failedReason ?? "" : null;
  const match = failed?.match(/^([A-Z_]+): ([\s\S]*)$/);
  const interrupted = !match && failed !== null && INTERRUPTED_REASON.test(failed);
  return {
    id: String(job.id),
    kind: job.data.kind,
    state,
    progress: job.progress && typeof job.progress === "object" ? (job.progress as BackupProgress) : null,
    result: job.returnvalue ?? null,
    errorCode: match?.[1] ?? (interrupted ? "BACKUP_JOB_INTERRUPTED" : null),
    error: failed === null ? null : match?.[2] ?? failed,
    createdAt: new Date(job.timestamp).toISOString(),
    finishedAt: typeof job.finishedOn === "number" ? new Date(job.finishedOn).toISOString() : null,
  };
}

/** Newest completed export finished less than 24 h ago (the download offered after a reload), or null. */
export async function findLatestCompletedExportJob(now = Date.now()): Promise<BackupJobView | null> {
  const jobs = (await systemBackupQueue.getJobs(["completed"], 0, 49, false)) as BackupJob[];
  const latest = jobs
    .filter((job) => job.data.kind === "export" && typeof job.finishedOn === "number")
    .sort((a, b) => (b.finishedOn ?? 0) - (a.finishedOn ?? 0))[0];
  if (!latest || now - (latest.finishedOn ?? 0) >= LATEST_JOB_MAX_AGE_MS) return null;
  return describeBackupJob(latest);
}

/**
 * Newest restore that ended (failed or completed) less than 24 h ago, or null. Jobs live in Redis, so this
 * survives the database swap: after logging in again the page can show how the last restore ended.
 */
export async function findLatestRestoreJob(now = Date.now()): Promise<BackupJobView | null> {
  const jobs = (await systemBackupQueue.getJobs(["failed", "completed"], 0, 49, false)) as BackupJob[];
  const latest = jobs
    .filter((job) => job.data.kind === "restore" && typeof job.finishedOn === "number")
    .sort((a, b) => (b.finishedOn ?? 0) - (a.finishedOn ?? 0))[0];
  if (!latest || now - (latest.finishedOn ?? 0) >= LATEST_JOB_MAX_AGE_MS) return null;
  return describeBackupJob(latest);
}
