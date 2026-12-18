// Demo reset: empties the ehs_demo database, the demo Redis keys (db 1) and the demo bucket,
// then reloads the demo data. Every step re-checks it is wired to demo resources first.
import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { getReadyBackupRedis } from "@/lib/backup/redis";
import { DEMO_DATABASE_NAME, DEMO_REDIS_DB, DEMO_S3_BUCKET } from "@/lib/demo-instance-env.mjs";
import { assertDemoInstanceSafe, isDemoMode } from "@/lib/demo-mode";
import {
  DEMO_RESET_LOCK_KEY,
  DEMO_RESETTING_KEY,
  acquireDemoResetLock,
  finishDemoReset,
  markDemoResetting,
} from "@/lib/demo-state";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export class DemoResetInProgressError extends Error {
  constructor(message = "A demo reset is already running.") {
    super(message);
    this.name = "DemoResetInProgressError";
  }
}

function assertDemoProcess() {
  if (!isDemoMode()) throw new Error("Demo reset requires DEMO_MODE=true.");
  assertDemoInstanceSafe(env);
}

async function truncateDemoDatabase() {
  assertDemoProcess();
  const [current] = await prisma.$queryRaw<Array<{ name: string }>>`select current_database() as name`;
  if (current?.name !== DEMO_DATABASE_NAME) {
    throw new Error(`Demo reset refused: connected to "${current?.name}", not ${DEMO_DATABASE_NAME}.`);
  }
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    select tablename from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations'`;
  if (!tables.length) return;
  const list = tables.map((table) => `"public"."${table.tablename.replaceAll('"', '""')}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

/** Kept across a reset: the lock, the flag and the nightly reset queue (BullMQ prefix "bull"). */
export function isPreservedDemoRedisKey(key: string) {
  return key === DEMO_RESET_LOCK_KEY || key === DEMO_RESETTING_KEY || key.startsWith("bull:demo-reset:");
}

async function clearDemoRedis() {
  assertDemoProcess();
  const redis = await getReadyBackupRedis();
  if (redis.options.db !== DEMO_REDIS_DB) {
    throw new Error(`Demo reset refused: Redis is on database ${redis.options.db}, not ${DEMO_REDIS_DB}.`);
  }
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, "COUNT", 500);
    cursor = next;
    const doomed = keys.filter((key) => !isPreservedDemoRedisKey(key));
    if (doomed.length) await redis.del(...doomed);
  } while (cursor !== "0");
}

async function clearDemoBucket() {
  assertDemoProcess();
  if (env.S3_BUCKET !== DEMO_S3_BUCKET) throw new Error(`Demo reset refused: the bucket is not ${DEMO_S3_BUCKET}.`);
  const s3 = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
  });
  try {
    let continuationToken: string | undefined;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: env.S3_BUCKET, ContinuationToken: continuationToken, MaxKeys: 1000 }));
      const objects = (page.Contents ?? []).flatMap((object) => (object.Key ? [{ Key: object.Key }] : []));
      if (objects.length) {
        await s3.send(new DeleteObjectsCommand({ Bucket: env.S3_BUCKET, Delete: { Objects: objects, Quiet: true } }));
      }
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
  } finally {
    s3.destroy();
  }
}

/** Takes the lock and marks the demo as resetting (pages show the waiting page from now on). */
export async function beginDemoReset(requestedBy: string) {
  assertDemoProcess();
  if (!(await acquireDemoResetLock(requestedBy))) throw new DemoResetInProgressError();
  try {
    await markDemoResetting();
  } catch (error) {
    // Without this the lock would block every reset until its TTL ran out.
    await finishDemoReset().catch((unlockError: unknown) => logger.error({ err: unlockError }, "demo_reset_unlock_failed"));
    throw error;
  }
  logger.info({ requestedBy }, "demo_reset_started");
}

/** Above this, a reset gets close to the 300 s TTL of the "resetting" flag (lib/demo-state.ts). */
export const DEMO_RESET_SLOW_MS = 240_000;

/** The reset itself; always releases the lock and the flag. */
export async function completeDemoReset(requestedBy: string) {
  const started = Date.now();
  try {
    await truncateDemoDatabase();
    await clearDemoRedis();
    await clearDemoBucket();
    const { seedDemo } = await import("../prisma/demo-seed");
    await seedDemo();
    const durationMs = Date.now() - started;
    logger.info({ requestedBy, durationMs }, "demo_reset_done");
    if (durationMs > DEMO_RESET_SLOW_MS) {
      // The flag may expire before the end: pages would leave the waiting page on a half-loaded demo.
      logger.warn({ requestedBy, durationMs, slowAfterMs: DEMO_RESET_SLOW_MS }, "demo_reset_slow");
    }
    return { durationMs };
  } catch (error) {
    logger.error({ err: error, requestedBy }, "demo_reset_failed");
    throw error;
  } finally {
    await finishDemoReset().catch((error: unknown) => logger.error({ err: error }, "demo_reset_unlock_failed"));
  }
}

export async function runDemoReset(requestedBy: string) {
  await beginDemoReset(requestedBy);
  return completeDemoReset(requestedBy);
}
