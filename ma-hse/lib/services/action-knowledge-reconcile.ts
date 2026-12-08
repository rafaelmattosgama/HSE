import { Prisma, type ActionSourceType, type ActionStatus } from "@prisma/client";
import {
  ACTION_KNOWLEDGE_SOURCE_TYPES,
  ACTION_KNOWLEDGE_STATUSES,
  getActionKnowledgeExclusion,
  type ActionKnowledgeExclusion,
} from "@/lib/action-knowledge";
import { env } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { buildActionKnowledgeJobs } from "@/lib/services/action-knowledge-queue";

export const RECONCILE_BATCH_LIMIT = 500;

type BackfillRow = { id: string; sourceType: ActionSourceType; status: ActionStatus; title: string; description: string };

export function planActionKnowledgeBackfill(rows: BackfillRow[]) {
  const excluded: Record<ActionKnowledgeExclusion, number> = { SOURCE: 0, STATUS: 0, QUALITY: 0 };
  const eligible: string[] = [];
  for (const row of rows) {
    const reason = getActionKnowledgeExclusion(row);
    if (reason) excluded[reason] += 1;
    else eligible.push(row.id);
  }
  return { eligible, excluded };
}

export async function findActionKnowledgeDrift(limit = RECONCILE_BATCH_LIMIT): Promise<string[]> {
  // Actions with weak text never get an entry, so they are filtered by quality in memory
  // to avoid re-queueing them every night.
  const missing = await prisma.action.findMany({
    where: {
      sourceType: { in: [...ACTION_KNOWLEDGE_SOURCE_TYPES] },
      status: { in: [...ACTION_KNOWLEDGE_STATUSES] },
      knowledgeEntry: { is: null },
    },
    select: { id: true, sourceType: true, status: true, title: true, description: true },
  });
  const missingIds = planActionKnowledgeBackfill(missing).eligible;

  const unindexed = env.OPENAI_API_KEY
    ? Prisma.sql`OR e."indexedAt" IS NULL OR e."embeddingModel" IS DISTINCT FROM ${env.OPENAI_EMBEDDING_MODEL}`
    : Prisma.empty;
  const drifted = await prisma.$queryRaw<Array<{ actionId: string }>>(Prisma.sql`
    SELECT e."actionId"
    FROM "ActionKnowledgeEntry" e
    INNER JOIN "Action" a ON a."id" = e."actionId"
    WHERE a."updatedAt" > e."updatedAt"
      OR a."status"::text NOT IN (${Prisma.join([...ACTION_KNOWLEDGE_STATUSES])})
      OR a."sourceType"::text NOT IN (${Prisma.join([...ACTION_KNOWLEDGE_SOURCE_TYPES])})
      ${unindexed}
    ORDER BY e."updatedAt" ASC
    LIMIT ${limit}
  `);

  return [...new Set([...missingIds, ...drifted.map((row) => row.actionId)])].slice(0, limit);
}

export async function reconcileActionKnowledge() {
  const ids = await findActionKnowledgeDrift();
  if (ids.length) {
    // Runs inside the worker: queue errors propagate so BullMQ retries the reconcile job
    // (enqueueActionKnowledgeSync would swallow them, which suits user operations only).
    const { actionKnowledgeSyncQueue } = await import("@/jobs/queues");
    await actionKnowledgeSyncQueue.addBulk(buildActionKnowledgeJobs(ids));
  }
  return { enqueued: ids.length };
}
