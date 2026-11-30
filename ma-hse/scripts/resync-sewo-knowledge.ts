import path from "node:path";
import { fileURLToPath } from "node:url";
import { SEWOStatus } from "@prisma/client";
import { handleIncidentKnowledgeSewoSync } from "@/jobs/handlers/incident-knowledge-sewo-sync";
import { getQueueConnection, incidentKnowledgeIndexQueue, incidentKnowledgeSewoSyncQueue } from "@/jobs/queues";
import { prisma } from "@/lib/prisma";

// Re-synchronizes every approved S-EWO into the knowledge base so that new derived
// fields (e.g. normalizedCauseCode) are filled. The sync fingerprint includes the
// causes, so changed records are rewritten and unchanged ones are skipped.
// It goes through the job handler (not the sync service directly) so that a
// rewritten document is re-queued for semantic indexing instead of dropping out
// of the 'INDEXED' search filter.
export async function resyncSewoKnowledge() {
  const records = await prisma.sEWO.findMany({
    where: { deletedAt: null, status: { in: [SEWOStatus.APPROVED, SEWOStatus.CLOSED] } },
    select: { id: true, plantId: true },
    orderBy: { createdAt: "asc" },
  });
  let synchronized = 0;
  const failed: string[] = [];
  for (const record of records) {
    try {
      await handleIncidentKnowledgeSewoSync({ sewoId: record.id, plantId: record.plantId });
      synchronized += 1;
    } catch (error) {
      failed.push(record.id);
      console.error(`Falhou o S-EWO ${record.id}:`, error instanceof Error ? error.message : error);
    }
  }
  return { total: records.length, synchronized, failed };
}

async function closeConnections() {
  await Promise.allSettled([
    incidentKnowledgeIndexQueue.close(),
    incidentKnowledgeSewoSyncQueue.close(),
    prisma.$disconnect(),
  ]);
  await Promise.allSettled([getQueueConnection().quit()]);
}

async function main() {
  const result = await resyncSewoKnowledge();
  console.log(`S-EWO ressincronizados: ${result.synchronized}/${result.total}`);
  if (result.failed.length) process.exitCode = 1;
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = fileURLToPath(import.meta.url);
  const resolved = path.resolve(entry);
  return process.platform === "win32" ? resolved.toLowerCase() === self.toLowerCase() : resolved === self;
}

if (isMainModule()) {
  main()
    .catch((error) => {
      console.error("Falhou a ressincronização dos S-EWO:", error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(closeConnections);
}
