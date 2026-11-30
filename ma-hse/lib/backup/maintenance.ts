import { getBackupRedis, getReadyBackupRedis } from "@/lib/backup/redis";
import { logger } from "@/lib/logger";

// Lives in Redis, not Postgres: the database is replaced during a restore.
export const MAINTENANCE_KEY = "maxsafety:maintenance";
const MAINTENANCE_TTL_SECONDS = 2 * 60 * 60;
const CACHE_MS = 5_000;
const CHECK_TIMEOUT_MS = 300;
// Waits between the 4 attempts to leave maintenance (~10 s in total).
const STOP_RETRY_DELAYS_MS = [1_000, 3_000, 6_000];

export type MaintenanceState = { jobId: string; actorUserId: string; startedAt: string };

let cache: { value: boolean; at: number } | null = null;

export async function startMaintenance(state: MaintenanceState) {
  await (await getReadyBackupRedis()).set(MAINTENANCE_KEY, JSON.stringify(state), "EX", MAINTENANCE_TTL_SECONDS);
  cache = null;
}

export async function refreshMaintenance() {
  await getBackupRedis().expire(MAINTENANCE_KEY, MAINTENANCE_TTL_SECONDS);
}

/** Leaving maintenance must not depend on one Redis call: retries with backoff before throwing. */
export async function stopMaintenance() {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await (await getReadyBackupRedis()).del(MAINTENANCE_KEY);
      cache = null;
      return;
    } catch (error) {
      const delay = STOP_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) throw error;
      logger.warn({ err: error, attempt: attempt + 1 }, "maintenance_stop_retry");
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

export async function readMaintenance(): Promise<MaintenanceState | null> {
  const raw = await getBackupRedis().get(MAINTENANCE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MaintenanceState;
  } catch {
    return null;
  }
}

/** Checked on every request (cached 5 s). Fails open if Redis errors or takes longer than 300 ms. */
export async function isMaintenanceActive(now = Date.now()) {
  if (cache && now - cache.at < CACHE_MS) return cache.value;
  let value = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  try {
    const exists = getBackupRedis().exists(MAINTENANCE_KEY);
    exists.catch(() => undefined); // a late rejection after the timeout must not go unhandled
    const timeout = new Promise<number>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve(0);
      }, CHECK_TIMEOUT_MS);
    });
    value = (await Promise.race([exists, timeout])) === 1;
    if (timedOut) logger.warn({ timeoutMs: CHECK_TIMEOUT_MS }, "maintenance_check_timeout_failed_open");
  } catch (error) {
    logger.warn({ err: error }, "maintenance_check_failed_open");
    value = false;
  } finally {
    if (timer) clearTimeout(timer);
  }
  cache = { value, at: now };
  return value;
}

export function resetMaintenanceCache() {
  cache = null;
}
