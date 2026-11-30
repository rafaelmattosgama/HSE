import { afterEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({ prisma: { sEWO: { findMany: vi.fn() }, $disconnect: vi.fn() } }));
const handlerMock = vi.hoisted(() => ({ handleIncidentKnowledgeSewoSync: vi.fn() }));
const queuesMock = vi.hoisted(() => ({
  getQueueConnection: vi.fn(() => ({ quit: vi.fn() })),
  incidentKnowledgeIndexQueue: { close: vi.fn() },
  incidentKnowledgeSewoSyncQueue: { close: vi.fn() },
}));

vi.mock("@/lib/prisma", () => prismaMock);
vi.mock("@/jobs/handlers/incident-knowledge-sewo-sync", () => handlerMock);
vi.mock("@/jobs/queues", () => queuesMock);

import { resyncSewoKnowledge } from "@/scripts/resync-sewo-knowledge";

afterEach(() => vi.clearAllMocks());

describe("resyncSewoKnowledge", () => {
  it("has no side effects at import (main is guarded)", () => {
    expect(prismaMock.prisma.sEWO.findMany).not.toHaveBeenCalled();
    expect(queuesMock.incidentKnowledgeIndexQueue.close).not.toHaveBeenCalled();
  });

  it("runs the sync job handler per approved S-EWO so re-indexing is queued, and counts failures", async () => {
    prismaMock.prisma.sEWO.findMany.mockResolvedValue([
      { id: "sewo-1", plantId: "plant-1" },
      { id: "sewo-2", plantId: "plant-2" },
      { id: "sewo-3", plantId: "plant-1" },
    ]);
    handlerMock.handleIncidentKnowledgeSewoSync
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(undefined);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await resyncSewoKnowledge();

    expect(handlerMock.handleIncidentKnowledgeSewoSync).toHaveBeenCalledTimes(3);
    expect(handlerMock.handleIncidentKnowledgeSewoSync).toHaveBeenNthCalledWith(1, { sewoId: "sewo-1", plantId: "plant-1" });
    expect(handlerMock.handleIncidentKnowledgeSewoSync).toHaveBeenNthCalledWith(2, { sewoId: "sewo-2", plantId: "plant-2" });
    expect(result).toEqual({ total: 3, synchronized: 2, failed: ["sewo-2"] });
    expect(consoleError).toHaveBeenCalledWith("Falhou o S-EWO sewo-2:", "boom");
    consoleError.mockRestore();
  });
});
