import { afterEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  prisma: {
    $queryRaw: vi.fn(),
    incidentKnowledgeDocument: { findMany: vi.fn() },
  },
}));
const embeddingsMock = vi.hoisted(() => ({ createIncidentKnowledgeEmbeddings: vi.fn() }));

vi.mock("@/lib/prisma", () => prismaMock);
vi.mock("@/lib/services/incident-knowledge-index-service", () => embeddingsMock);

import {
  findKnowledgeDocumentIdsByCauseCodes,
  findSimilarKnowledgeDocumentIds,
  loadKnowledgeCandidateDocuments,
} from "@/lib/services/incident-knowledge-retrieval";

afterEach(() => vi.clearAllMocks());

describe("incident knowledge retrieval", () => {
  it("returns semantic hits above the threshold", async () => {
    embeddingsMock.createIncidentKnowledgeEmbeddings.mockResolvedValue([[0.1, 0.2]]);
    prismaMock.prisma.$queryRaw.mockResolvedValue([
      { documentId: "doc-1", similarity: 0.71 },
      { documentId: "doc-2", similarity: 0.2 },
    ]);

    const hits = await findSimilarKnowledgeDocumentIds({ text: "Forklift hit a rack in the warehouse", excludeSewoId: "sewo-1", limit: 10 });

    expect(hits).toEqual([{ documentId: "doc-1", similarity: 0.71 }]);
    expect(embeddingsMock.createIncidentKnowledgeEmbeddings).toHaveBeenCalledWith(["Forklift hit a rack in the warehouse"], undefined);
  });

  it("skips the embedding call for empty text", async () => {
    await expect(findSimilarKnowledgeDocumentIds({ text: "   ", limit: 5 })).resolves.toEqual([]);
    expect(embeddingsMock.createIncidentKnowledgeEmbeddings).not.toHaveBeenCalled();
  });

  it("finds documents by confirmed cause codes and keeps documents without a source S-EWO", async () => {
    prismaMock.prisma.incidentKnowledgeDocument.findMany.mockResolvedValue([{ id: "doc-3" }]);

    await expect(findKnowledgeDocumentIdsByCauseCodes({ causeCodes: ["6-5-failure-breakage"], excludeSewoId: "sewo-1", limit: 10 }))
      .resolves.toEqual(["doc-3"]);
    const where = prismaMock.prisma.incidentKnowledgeDocument.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ sourceSewoId: null }, { sourceSewoId: { not: "sewo-1" } }]);
    expect(JSON.stringify(where)).toContain("6-5-failure-breakage");
  });

  it("loads candidate documents with sanitized measures and confirmed cause codes", async () => {
    prismaMock.prisma.incidentKnowledgeDocument.findMany.mockResolvedValue([{
      id: "doc-1", sourceType: "CURRENT_SEWO", plantId: "plant-2", plant: { name: "Plant 2" },
      record: {
        id: "rec-1", incidentCode: "S-2026-1",
        causes: [{ normalizedCauseCode: "6-5-failure-breakage" }, { normalizedCauseCode: null }],
        actions: [{ id: "ka-1", description: "Install a fixed guard", actionType: "CORRECTIVE", status: "COMPLETED" }],
      },
    }]);

    const documents = await loadKnowledgeCandidateDocuments(["doc-1"]);

    expect(documents).toEqual([{
      documentId: "doc-1", recordId: "rec-1", sourceType: "CURRENT_SEWO", plantId: "plant-2", plantName: "Plant 2",
      code: "S-2026-1", confirmedCauseCodes: ["6-5-failure-breakage"],
      actions: [{ id: "ka-1", description: "Install a fixed guard", actionType: "CORRECTIVE", status: "COMPLETED" }],
    }]);
  });
});
