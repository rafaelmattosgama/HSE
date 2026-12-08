import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  prisma: {
    $queryRaw: vi.fn(),
    actionKnowledgeEntry: { findMany: vi.fn() },
  },
}));
const embeddingsMock = vi.hoisted(() => ({ createIncidentKnowledgeEmbeddings: vi.fn() }));

vi.mock("@/lib/prisma", () => prismaMock);
vi.mock("@/lib/services/incident-knowledge-index-service", () => embeddingsMock);

import {
  findSimilarActionKnowledge,
  loadAppliedMeasures,
  searchActionKnowledgeText,
} from "@/lib/services/action-knowledge-retrieval";

beforeEach(() => {
  vi.clearAllMocks();
  embeddingsMock.createIncidentKnowledgeEmbeddings.mockResolvedValue([[0.1, 0.2]]);
});

describe("findSimilarActionKnowledge", () => {
  it("drops rows below the similarity threshold", async () => {
    prismaMock.prisma.$queryRaw.mockResolvedValue([
      { actionId: "a1", similarity: 0.5 },
      { actionId: "a2", similarity: 0.34 },
    ]);
    const hits = await findSimilarActionKnowledge({ text: "Hand trapped in the press during feeding", limit: 5 });
    expect(hits).toEqual([{ actionId: "a1", similarity: 0.5 }]);
  });

  it("returns [] without embedding when the sanitized text is empty", async () => {
    const hits = await findSimilarActionKnowledge({ text: "   ", limit: 5 });
    expect(hits).toEqual([]);
    expect(embeddingsMock.createIncidentKnowledgeEmbeddings).not.toHaveBeenCalled();
    expect(prismaMock.prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("includes exclusion and filters in the SQL when given", async () => {
    prismaMock.prisma.$queryRaw.mockResolvedValue([]);
    await findSimilarActionKnowledge({
      text: "Hand trapped in the press during feeding",
      excludeActionIds: ["x1", "x2"],
      filters: { plantId: "plant-1", sourceType: "SMAT", status: "CLOSED" },
      limit: 5,
    });
    const query = prismaMock.prisma.$queryRaw.mock.calls[0][0] as { strings: string[]; values: unknown[] };
    const sql = query.strings.join("?");
    expect(sql).toContain('e."plantId" =');
    expect(sql).toContain('e."sourceType"::text =');
    expect(sql).toContain('e."status"::text =');
    expect(sql).toContain('e."actionId" NOT IN');
    expect(query.values).toEqual(expect.arrayContaining(["plant-1", "SMAT", "CLOSED", "x1", "x2"]));
  });

  it("omits exclusion and filters when not given", async () => {
    prismaMock.prisma.$queryRaw.mockResolvedValue([]);
    await findSimilarActionKnowledge({ text: "Hand trapped in the press during feeding", limit: 5 });
    const query = prismaMock.prisma.$queryRaw.mock.calls[0][0] as { strings: string[] };
    const sql = query.strings.join("?");
    expect(sql).not.toContain("NOT IN");
    expect(sql).not.toContain('e."plantId" =');
  });
});

describe("searchActionKnowledgeText", () => {
  it("requires every word of 3+ characters, applies filters and exclusion, and orders by closure date", async () => {
    prismaMock.prisma.actionKnowledgeEntry.findMany.mockResolvedValue([{ actionId: "a1" }, { actionId: "a2" }]);
    const ids = await searchActionKnowledgeText({
      query: "fixed a guard",
      excludeActionIds: ["x1"],
      filters: { plantId: "plant-1", sourceType: "MANUAL", status: "ONGOING" },
      limit: 7,
    });
    expect(ids).toEqual(["a1", "a2"]);
    expect(prismaMock.prisma.actionKnowledgeEntry.findMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { content: { contains: "fixed", mode: "insensitive" } },
          { content: { contains: "guard", mode: "insensitive" } },
        ],
        plantId: "plant-1",
        sourceType: "MANUAL",
        status: "ONGOING",
        actionId: { notIn: ["x1"] },
      },
      orderBy: [{ actionClosedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 7,
      select: { actionId: true },
    });
  });

  it("splits on punctuation and keeps accented words intact", async () => {
    prismaMock.prisma.actionKnowledgeEntry.findMany.mockResolvedValue([]);
    await searchActionKnowledgeText({ query: "guard, fence! proteção", limit: 5 });
    const where = prismaMock.prisma.actionKnowledgeEntry.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([
      { content: { contains: "guard", mode: "insensitive" } },
      { content: { contains: "fence", mode: "insensitive" } },
      { content: { contains: "proteção", mode: "insensitive" } },
    ]);
  });

  it("returns [] without querying when no word has 3 characters", async () => {
    expect(await searchActionKnowledgeText({ query: "a to", limit: 5 })).toEqual([]);
    expect(prismaMock.prisma.actionKnowledgeEntry.findMany).not.toHaveBeenCalled();
  });
});

describe("loadAppliedMeasures", () => {
  it("returns measures in the requested order with plant code and name", async () => {
    const base = {
      plantId: "p1", actionCode: null, sourceType: "MANUAL", status: "CLOSED", originLabel: "Manual",
      measureText: "m", closureText: null, contextText: null, areaName: null, workstationName: null,
      actionCreatedAt: new Date("2026-01-01"), actionClosedAt: null,
      plant: { code: "pl01", name: "Plant 1" },
    };
    prismaMock.prisma.actionKnowledgeEntry.findMany.mockResolvedValue([
      { ...base, actionId: "a1" },
      { ...base, actionId: "a2" },
    ]);
    const result = await loadAppliedMeasures(["a2", "missing", "a1"]);
    expect(result.map((measure) => measure.actionId)).toEqual(["a2", "a1"]);
    expect(result[0]).toMatchObject({ plantCode: "pl01", plantName: "Plant 1" });
    expect(result[0]).not.toHaveProperty("plant");
  });

  it("returns [] for no ids without querying", async () => {
    expect(await loadAppliedMeasures([])).toEqual([]);
    expect(prismaMock.prisma.actionKnowledgeEntry.findMany).not.toHaveBeenCalled();
  });
});
