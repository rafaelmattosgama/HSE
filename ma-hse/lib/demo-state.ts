// Demo reset state, kept in the demo Redis (db 1): "resetting" flag and the reset lock.
import { getReadyBackupRedis } from "@/lib/backup/redis";

export const DEMO_RESETTING_KEY = "maxsafety:demo:resetting";
export const DEMO_RESET_LOCK_KEY = "maxsafety:demo:reset-lock";
// TTLs so a process that dies mid-reset never leaves the demo stuck.
const RESETTING_TTL_SECONDS = 300;
const LOCK_TTL_SECONDS = 600;

/** Throws when Redis cannot be read: callers decide (the status route answers 503). */
export async function isDemoResetting() {
  return (await (await getReadyBackupRedis()).exists(DEMO_RESETTING_KEY)) === 1;
}

export async function acquireDemoResetLock(owner: string) {
  const redis = await getReadyBackupRedis();
  return (await redis.set(DEMO_RESET_LOCK_KEY, owner, "EX", LOCK_TTL_SECONDS, "NX")) === "OK";
}

export async function markDemoResetting() {
  await (await getReadyBackupRedis()).set(DEMO_RESETTING_KEY, "1", "EX", RESETTING_TTL_SECONDS);
}

export async function finishDemoReset() {
  await (await getReadyBackupRedis()).del(DEMO_RESETTING_KEY, DEMO_RESET_LOCK_KEY);
}
