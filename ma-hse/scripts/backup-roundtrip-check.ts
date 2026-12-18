// Backup → change → restore round trip against the development demo database (ehs_demo) only.
// Run: npm run dev:demo -- backup-check (development containers must be up: docker compose up -d)
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ensureBackupBucket, listAttachmentObjects } from "@/lib/backup/backup-storage";
import { createBackupFile } from "@/lib/backup/export-service";
import { getReadyBackupRedis } from "@/lib/backup/redis";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";
import { assertDemoInstanceSafe, isDemoMode } from "@/lib/demo-mode";
import { env } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { StorageService } from "@/lib/services/storage-service";

const MARKER_KEY = "backup-check.marker";
const MARKER_OBJECT = "backup-check/marker.txt";

async function snapshot() {
  const [plants, users, communications, actions, sewos] = await Promise.all([
    prisma.plant.count(), prisma.user.count(), prisma.communication.count(), prisma.action.count(), prisma.sEWO.count(),
  ]);
  const objects = (await listAttachmentObjects()).map((object) => object.key).sort();
  return { plants, users, communications, actions, sewos, objects };
}

async function main() {
  if (!isDemoMode()) throw new Error("Corra com: npm run dev:demo -- backup-check");
  if (env.APP_ENV === "production") throw new Error("O teste de backup só corre em desenvolvimento.");
  assertDemoInstanceSafe(env);
  if (!env.BACKUP_PG_DOCKER_CONTAINER) throw new Error("Defina BACKUP_PG_DOCKER_CONTAINER (contentor postgres da demo).");

  const workDir = await mkdtemp(path.join(os.tmpdir(), "mxbk-check-"));
  const password = "verificacao-backup-2026";
  // The backup Redis client has no offline queue: connect before the restore sets the maintenance flag.
  const redis = await getReadyBackupRedis(10_000);
  try {
    await ensureBackupBucket();
    const before = await snapshot();
    const backup = await createBackupFile({ password, actorEmail: "backup-check@local", workDir: path.join(workDir, "export") });
    console.log(`Backup criado: ${backup.size} bytes, ${backup.summary.objectCount} anexos.`);

    await prisma.systemParameter.create({ data: { plantId: null, key: MARKER_KEY, valueJson: { at: new Date().toISOString() } } });
    await StorageService.uploadObject({ key: MARKER_OBJECT, contentType: "text/plain", body: Buffer.from("marker") });

    const actor = await prisma.user.findFirstOrThrow({ select: { id: true } });
    await restoreFromBackupFile({
      encryptedFilePath: backup.filePath,
      password,
      actorUserId: actor.id,
      actorEmail: "backup-check@local",
      jobId: "backup-check",
      workDir: path.join(workDir, "restore"),
      onProgress: (progress) => console.log(`  ${progress.phase}${progress.total ? ` ${progress.done ?? 0}/${progress.total}` : ""}`),
      resetQueues: async () => undefined,
    });

    const after = await snapshot();
    const marker = await prisma.systemParameter.findFirst({ where: { plantId: null, key: MARKER_KEY } });
    const same = JSON.stringify(before) === JSON.stringify(after);
    if (!same || marker || after.objects.includes(MARKER_OBJECT)) {
      console.error({ before, after, markerRow: Boolean(marker) });
      throw new Error("Verificação falhou: o estado reposto não corresponde ao backup.");
    }
    console.log("OK: backup e reposição verificados.", { ...after, objects: after.objects.length });
  } finally {
    await rm(workDir, { recursive: true, force: true });
    await prisma.$disconnect();
    await redis.quit().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
