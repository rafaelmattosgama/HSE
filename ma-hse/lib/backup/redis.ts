import IORedis from "ioredis";
import { BackupError } from "@/lib/backup/errors";
import { env } from "@/lib/env";

let client: IORedis | null = null;

/** Shared Redis client for maintenance flags and upload sessions (not the BullMQ connection). */
export function getBackupRedis() {
  if (!client) {
    client = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 2_000, enableOfflineQueue: false });
    client.on("error", () => undefined);
  }
  return client;
}

const READY_TIMEOUT_MS = 2_000;

/**
 * Like getBackupRedis, but waits (up to 2 s) for the connection. With the offline queue
 * disabled, a command sent right after boot would otherwise reject immediately.
 */
export async function getReadyBackupRedis(timeoutMs = READY_TIMEOUT_MS) {
  const redis = getBackupRedis();
  if (redis.status === "ready") return redis;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      redis.off("ready", onReady);
      reject(new BackupError("BACKUP_REDIS_UNAVAILABLE", "Redis indisponível. Tente novamente dentro de instantes."));
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      resolve();
    };
    redis.once("ready", onReady);
  });
  return redis;
}
