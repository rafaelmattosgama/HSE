import { createHash } from "node:crypto";
import { ActionStatus, Prisma } from "@prisma/client";
import { buildActionKnowledgeContent, getActionKnowledgeExclusion } from "@/lib/action-knowledge";
import { env } from "@/lib/env";
import { formatActionCode } from "@/lib/helpers";
import { prisma } from "@/lib/prisma";
import { createIncidentKnowledgeEmbeddings } from "@/lib/services/incident-knowledge-index-service";
import { sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";

export const ACTION_KNOWLEDGE_EMBEDDING_MAX_CHARS = 8_000;

export type ActionKnowledgeSyncResult = "SKIPPED_MISSING" | "DELETED" | "UNCHANGED" | "STORED_WITHOUT_EMBEDDING" | "INDEXED" | "SUPERSEDED";

// Owners, co-owners, closers, attachments and follow-ups are deliberately not selected.
const ACTION_SELECT = {
  id: true,
  plantId: true,
  sourceType: true,
  status: true,
  title: true,
  description: true,
  closureComment: true,
  closedAt: true,
  createdAt: true,
  sequenceNumber: true,
  manualOrigin: true,
  plant: { select: { code: true } },
  communication: {
    select: { type: true, description: true, area: { select: { name: true } }, workstation: { select: { name: true } } },
  },
  smatLinks: {
    take: 1,
    orderBy: { createdAt: "asc" },
    select: { smatAudit: { select: { areaExamined: true, locationExamined: true, notes: true } } },
  },
} satisfies Prisma.ActionSelect;

export async function syncActionKnowledge(actionId: string): Promise<ActionKnowledgeSyncResult> {
  const action = await prisma.action.findUnique({ where: { id: actionId }, select: ACTION_SELECT });
  if (!action) return "SKIPPED_MISSING";

  if (getActionKnowledgeExclusion(action)) {
    await prisma.actionKnowledgeEntry.deleteMany({ where: { actionId } });
    return "DELETED";
  }

  const built = buildActionKnowledgeContent({
    sourceType: action.sourceType,
    status: action.status,
    title: action.title,
    description: action.description,
    closureComment: action.closureComment,
    manualOrigin: action.manualOrigin,
    communication: action.communication
      ? {
          type: action.communication.type,
          description: action.communication.description,
          areaName: action.communication.area?.name ?? null,
          workstationName: action.communication.workstation?.name ?? null,
        }
      : null,
    smat: action.smatLinks[0]?.smatAudit ?? null,
  });
  const contentHash = createHash("sha256").update(built.content).digest("hex");
  const fields = {
    plantId: action.plantId,
    sourceType: action.sourceType,
    actionCode: formatActionCode(action.plant.code, action.sequenceNumber),
    status: action.status,
    originLabel: built.originLabel,
    measureText: built.measureText,
    closureText: built.closureText,
    contextText: built.contextText,
    areaName: built.areaName,
    workstationName: built.workstationName,
    actionCreatedAt: action.createdAt,
    actionClosedAt: action.status === ActionStatus.CLOSED ? action.closedAt : null,
  };

  const existing = await prisma.actionKnowledgeEntry.findUnique({ where: { actionId }, select: { contentHash: true, indexedAt: true, embeddingModel: true } });
  if (existing && existing.contentHash === contentHash && existing.indexedAt && existing.embeddingModel === env.OPENAI_EMBEDDING_MODEL) {
    await prisma.actionKnowledgeEntry.update({ where: { actionId }, data: fields });
    return "UNCHANGED";
  }

  // Upsert and vector reset are atomic so a stale embedding never survives a content change.
  await prisma.$transaction(async (tx) => {
    await tx.actionKnowledgeEntry.upsert({
      where: { actionId },
      create: { actionId, ...fields, content: built.content, contentHash },
      update: { ...fields, content: built.content, contentHash, embeddingModel: null, indexedAt: null },
    });
    await tx.$executeRaw(Prisma.sql`UPDATE "ActionKnowledgeEntry" SET "embedding" = NULL WHERE "actionId" = ${actionId}`);
  });

  if (!env.OPENAI_API_KEY) return "STORED_WITHOUT_EMBEDDING";
  // Cap what is sent to the provider; the stored content and its hash stay complete.
  const embeddingText = sanitizeIncidentKnowledgeEmbeddingText(built.content)?.slice(0, ACTION_KNOWLEDGE_EMBEDDING_MAX_CHARS);
  if (!embeddingText) return "STORED_WITHOUT_EMBEDDING";

  // Throws on API errors so the queue retries.
  const [vector] = await createIncidentKnowledgeEmbeddings([embeddingText]);
  if (!vector || vector.length === 0) throw new Error("Empty embedding response");
  // Guarded by contentHash: 0 rows means a newer sync superseded this one.
  const updated = await prisma.$executeRaw(Prisma.sql`
    UPDATE "ActionKnowledgeEntry"
    SET "embedding" = ${`[${vector.join(",")}]`}::vector,
        "embeddingModel" = ${env.OPENAI_EMBEDDING_MODEL},
        "indexedAt" = NOW()
    WHERE "actionId" = ${actionId} AND "contentHash" = ${contentHash}
  `);
  return updated === 0 ? "SUPERSEDED" : "INDEXED";
}
