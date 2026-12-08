import { Prisma, type ActionSourceType, type ActionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createIncidentKnowledgeEmbeddings } from "@/lib/services/incident-knowledge-index-service";
import { sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";
import { SIMILARITY_THRESHOLD } from "@/lib/services/incident-knowledge-retrieval";

export type AppliedMeasureFilters = {
  plantId?: string;
  sourceType?: "COMMUNICATION" | "SMAT" | "MANUAL";
  status?: "ONGOING" | "CLOSED";
};

function sqlFilters(filters: AppliedMeasureFilters | undefined, excludeActionIds: string[] | undefined) {
  const parts: Prisma.Sql[] = [];
  if (filters?.plantId) parts.push(Prisma.sql`AND e."plantId" = ${filters.plantId}`);
  if (filters?.sourceType) parts.push(Prisma.sql`AND e."sourceType"::text = ${filters.sourceType}`);
  if (filters?.status) parts.push(Prisma.sql`AND e."status"::text = ${filters.status}`);
  if (excludeActionIds?.length) parts.push(Prisma.sql`AND e."actionId" NOT IN (${Prisma.join(excludeActionIds)})`);
  return parts.length ? Prisma.join(parts, " ") : Prisma.empty;
}

/** Semantic search over applied measures of every plant. Throws when embeddings are unavailable. */
export async function findSimilarActionKnowledge(input: {
  text: string;
  excludeActionIds?: string[];
  filters?: AppliedMeasureFilters;
  limit: number;
  signal?: AbortSignal;
}): Promise<Array<{ actionId: string; similarity: number }>> {
  const safeText = sanitizeIncidentKnowledgeEmbeddingText(input.text)?.slice(0, 2_000);
  if (!safeText) return [];
  const [queryVector] = await createIncidentKnowledgeEmbeddings([safeText], input.signal);
  const vector = `[${queryVector.join(",")}]`;
  const rows = await prisma.$queryRaw<Array<{ actionId: string; similarity: number }>>(Prisma.sql`
    SELECT e."actionId" AS "actionId", (1 - (e."embedding" <=> ${vector}::vector))::float8 AS "similarity"
    FROM "ActionKnowledgeEntry" e
    WHERE e."embedding" IS NOT NULL
      ${sqlFilters(input.filters, input.excludeActionIds)}
    ORDER BY e."embedding" <=> ${vector}::vector
    LIMIT ${input.limit}
  `);
  return rows.filter((row) => row.similarity >= SIMILARITY_THRESHOLD);
}

/** Text fallback when semantic search is unavailable: every word (3+ chars) must appear. */
export async function searchActionKnowledgeText(input: {
  query: string;
  excludeActionIds?: string[];
  filters?: AppliedMeasureFilters;
  limit: number;
}): Promise<string[]> {
  const words = input.query.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3).slice(0, 8);
  if (!words.length) return [];
  const rows = await prisma.actionKnowledgeEntry.findMany({
    where: {
      AND: words.map((word) => ({ content: { contains: word, mode: "insensitive" as const } })),
      ...(input.filters?.plantId ? { plantId: input.filters.plantId } : {}),
      ...(input.filters?.sourceType ? { sourceType: input.filters.sourceType } : {}),
      ...(input.filters?.status ? { status: input.filters.status } : {}),
      ...(input.excludeActionIds?.length ? { actionId: { notIn: input.excludeActionIds } } : {}),
    },
    orderBy: [{ actionClosedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    take: input.limit,
    select: { actionId: true },
  });
  return rows.map((row) => row.actionId);
}

export type AppliedMeasure = {
  actionId: string;
  plantId: string;
  plantCode: string;
  plantName: string;
  actionCode: string | null;
  sourceType: ActionSourceType;
  status: ActionStatus;
  originLabel: string;
  measureText: string;
  closureText: string | null;
  contextText: string | null;
  areaName: string | null;
  workstationName: string | null;
  actionCreatedAt: Date;
  actionClosedAt: Date | null;
};

export async function loadAppliedMeasures(actionIds: string[]): Promise<AppliedMeasure[]> {
  if (!actionIds.length) return [];
  const rows = await prisma.actionKnowledgeEntry.findMany({
    where: { actionId: { in: actionIds } },
    select: {
      actionId: true, plantId: true, actionCode: true, sourceType: true, status: true, originLabel: true,
      measureText: true, closureText: true, contextText: true, areaName: true, workstationName: true,
      actionCreatedAt: true, actionClosedAt: true,
      plant: { select: { code: true, name: true } },
    },
  });
  const byId = new Map(rows.map((row) => [row.actionId, row]));
  return actionIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { plant, ...rest } = row;
    return [{ ...rest, plantCode: plant.code, plantName: plant.name }];
  });
}
