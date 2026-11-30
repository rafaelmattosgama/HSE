import { IncidentKnowledgeCauseAssessment, IncidentKnowledgeReviewStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createIncidentKnowledgeEmbeddings } from "@/lib/services/incident-knowledge-index-service";
import { sanitizeIncidentKnowledgeEmbeddingText, sanitizeIncidentKnowledgeText } from "@/lib/services/incident-knowledge-privacy";

export const SIMILARITY_THRESHOLD = 0.35;

function excludeSewoWhere(excludeSewoId?: string | null): Prisma.IncidentKnowledgeDocumentWhereInput {
  // Prisma's `not` drops NULL rows, so documents without a source S-EWO (PDFs) must be kept explicitly.
  return excludeSewoId ? { OR: [{ sourceSewoId: null }, { sourceSewoId: { not: excludeSewoId } }] } : {};
}

/** Semantic search over approved, indexed knowledge. Throws when embeddings are unavailable. */
export async function findSimilarKnowledgeDocumentIds(input: {
  text: string;
  excludeSewoId?: string | null;
  limit: number;
  signal?: AbortSignal;
}): Promise<Array<{ documentId: string; similarity: number }>> {
  const safeText = sanitizeIncidentKnowledgeEmbeddingText(input.text)?.slice(0, 2_000);
  if (!safeText) return [];

  const [queryVector] = await createIncidentKnowledgeEmbeddings([safeText], input.signal);
  const vector = `[${queryVector.join(",")}]`;
  const exclude = input.excludeSewoId
    ? Prisma.sql`AND (d."sourceSewoId" IS NULL OR d."sourceSewoId" <> ${input.excludeSewoId})`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<Array<{ documentId: string; similarity: number }>>(Prisma.sql`
    WITH hits AS (
      SELECT DISTINCT ON (c."documentId") c."documentId" AS "documentId",
        (1 - (c."embedding" <=> ${vector}::vector))::float8 AS "similarity"
      FROM "IncidentKnowledgeChunk" c
      INNER JOIN "IncidentKnowledgeDocument" d ON d."id" = c."documentId"
      WHERE d."archivedAt" IS NULL
        AND d."reviewStatus" = 'APPROVED'
        AND d."extractionStatus" = 'INDEXED'
        AND c."embedding" IS NOT NULL
        ${exclude}
      ORDER BY c."documentId", c."embedding" <=> ${vector}::vector
    )
    SELECT * FROM hits ORDER BY "similarity" DESC LIMIT ${input.limit}
  `);
  return rows.filter((row) => row.similarity >= SIMILARITY_THRESHOLD);
}

export async function findKnowledgeDocumentIdsByCauseCodes(input: {
  causeCodes: string[];
  excludeSewoId?: string | null;
  limit: number;
}): Promise<string[]> {
  if (!input.causeCodes.length) return [];
  const documents = await prisma.incidentKnowledgeDocument.findMany({
    where: {
      archivedAt: null,
      reviewStatus: IncidentKnowledgeReviewStatus.APPROVED,
      ...excludeSewoWhere(input.excludeSewoId),
      record: {
        is: {
          causes: {
            some: {
              normalizedCauseCode: { in: input.causeCodes },
              assessmentStatus: IncidentKnowledgeCauseAssessment.CONFIRMED,
            },
          },
        },
      },
    },
    orderBy: [{ incidentDate: "desc" }, { createdAt: "desc" }],
    take: input.limit,
    select: { id: true },
  });
  return documents.map((document) => document.id);
}

export type KnowledgeCandidateDocument = {
  documentId: string;
  recordId: string;
  sourceType: string;
  plantId: string;
  plantName: string;
  code: string | null;
  confirmedCauseCodes: string[];
  actions: Array<{ id: string; description: string; actionType: string | null; status: string }>;
};

export async function loadKnowledgeCandidateDocuments(documentIds: string[]): Promise<KnowledgeCandidateDocument[]> {
  if (!documentIds.length) return [];
  const documents = await prisma.incidentKnowledgeDocument.findMany({
    where: { id: { in: documentIds }, archivedAt: null, reviewStatus: IncidentKnowledgeReviewStatus.APPROVED },
    select: {
      id: true,
      sourceType: true,
      plantId: true,
      plant: { select: { name: true } },
      record: {
        select: {
          id: true,
          incidentCode: true,
          causes: {
            where: { assessmentStatus: IncidentKnowledgeCauseAssessment.CONFIRMED },
            select: { normalizedCauseCode: true },
          },
          actions: { select: { id: true, description: true, actionType: true, status: true } },
        },
      },
    },
  });

  return documents.flatMap((document) => {
    if (!document.record) return [];
    return [{
      documentId: document.id,
      recordId: document.record.id,
      sourceType: document.sourceType,
      plantId: document.plantId,
      plantName: document.plant.name,
      code: document.record.incidentCode,
      confirmedCauseCodes: document.record.causes.flatMap((cause) => cause.normalizedCauseCode ? [cause.normalizedCauseCode] : []),
      actions: document.record.actions.flatMap((action) => {
        const description = sanitizeIncidentKnowledgeText(action.description)?.trim();
        return description ? [{ id: action.id, description, actionType: action.actionType, status: action.status }] : [];
      }),
    }];
  });
}
