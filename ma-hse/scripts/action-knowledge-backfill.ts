import "dotenv/config";
import { prisma } from "../lib/prisma";
import { planActionKnowledgeBackfill } from "../lib/services/action-knowledge-reconcile";
import { buildActionKnowledgeJobs } from "../lib/services/action-knowledge-queue";

const apply = process.argv.includes("--apply");
const BATCH_SIZE = 500;

// Loaded lazily so the dry-run does not need Redis.
let queues: typeof import("../jobs/queues") | null = null;

async function main() {
  const rows = await prisma.action.findMany({
    select: { id: true, sourceType: true, status: true, title: true, description: true },
  });
  const { eligible, excluded } = planActionKnowledgeBackfill(rows);
  const existingEntries = await prisma.actionKnowledgeEntry.count();

  console.log(`Total de ações: ${rows.length}`);
  console.log(`Elegíveis: ${eligible.length}`);
  console.log(`Excluídas por origem: ${excluded.SOURCE}`);
  console.log(`Excluídas por estado: ${excluded.STATUS}`);
  console.log(`Excluídas por qualidade: ${excluded.QUALITY}`);
  console.log(`Entradas já existentes: ${existingEntries}`);
  console.log(`Indexações estimadas: ${eligible.length}`);

  if (!apply) {
    console.log("Dry-run: nothing was queued. Re-run with --apply.");
    return;
  }

  // Queue errors propagate on purpose so the script fails visibly.
  queues = await import("../jobs/queues");
  const queue = queues.actionKnowledgeSyncQueue;
  let queued = 0;
  for (let i = 0; i < eligible.length; i += BATCH_SIZE) {
    const batch = eligible.slice(i, i + BATCH_SIZE);
    await queue.addBulk(buildActionKnowledgeJobs(batch));
    queued += batch.length;
  }
  console.log(`Ações postas na fila: ${queued}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    if (queues) {
      // The queues share one Redis connection that BullMQ does not close: quit it so the process exits.
      await queues.actionKnowledgeSyncQueue.close();
      await Promise.allSettled([queues.getQueueConnection().quit()]);
    }
  });
