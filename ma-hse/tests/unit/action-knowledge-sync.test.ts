import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actionFindUnique: vi.fn(),
  entryFindUnique: vi.fn(),
  entryUpsert: vi.fn(),
  entryUpdate: vi.fn(),
  entryDeleteMany: vi.fn(),
  executeRaw: vi.fn(),
  txExecuteRaw: vi.fn(),
  txUpsert: vi.fn(),
  sanitize: vi.fn(),
  embed: vi.fn(),
  env: { OPENAI_API_KEY: "key", OPENAI_EMBEDDING_MODEL: "text-embedding-3-small" } as { OPENAI_API_KEY: string | undefined; OPENAI_EMBEDDING_MODEL: string },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    action: { findUnique: mocks.actionFindUnique },
    actionKnowledgeEntry: { findUnique: mocks.entryFindUnique, upsert: mocks.txUpsert, update: mocks.entryUpdate, deleteMany: mocks.entryDeleteMany },
    $executeRaw: mocks.executeRaw,
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ actionKnowledgeEntry: { upsert: mocks.txUpsert }, $executeRaw: mocks.txExecuteRaw }),
  },
}));
vi.mock("@/lib/services/incident-knowledge-privacy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/incident-knowledge-privacy")>()),
  sanitizeIncidentKnowledgeEmbeddingText: mocks.sanitize,
}));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/services/incident-knowledge-index-service", () => ({ createIncidentKnowledgeEmbeddings: mocks.embed }));

import { ACTION_KNOWLEDGE_EMBEDDING_MAX_CHARS, syncActionKnowledge } from "@/lib/services/action-knowledge-sync";

function action(overrides: Record<string, unknown> = {}) {
  return {
    id: "a1",
    plantId: "p1",
    sourceType: "COMMUNICATION",
    status: "CLOSED",
    title: "Fixed guard",
    description: "Install a fixed guard on roller 2",
    closureComment: "Guard installed",
    closedAt: new Date("2026-12-01T10:00:00Z"),
    createdAt: new Date("2026-11-01T10:00:00Z"),
    sequenceNumber: 12,
    manualOrigin: null,
    plant: { code: "lis" },
    communication: { type: "NEAR_MISS", description: "Hand close to roller", area: { name: "Stamping" }, workstation: { name: "Line 2" } },
    smatLinks: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.OPENAI_API_KEY = "key";
  mocks.txUpsert.mockResolvedValue({});
  mocks.txExecuteRaw.mockResolvedValue(1);
  mocks.sanitize.mockImplementation((v: string) => v);
  mocks.entryUpdate.mockResolvedValue({});
  mocks.entryDeleteMany.mockResolvedValue({ count: 1 });
  mocks.executeRaw.mockResolvedValue(1);
  mocks.embed.mockResolvedValue([[0.1, 0.2]]);
});

describe("syncActionKnowledge", () => {
  it("returns SKIPPED_MISSING when the action no longer exists", async () => {
    mocks.actionFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("SKIPPED_MISSING");
    expect(mocks.txUpsert).not.toHaveBeenCalled();
  });

  it("deletes the entry when the action is no longer eligible", async () => {
    mocks.actionFindUnique.mockResolvedValue(action({ status: "OPEN" }));
    await expect(syncActionKnowledge("a1")).resolves.toBe("DELETED");
    expect(mocks.entryDeleteMany).toHaveBeenCalledWith({ where: { actionId: "a1" } });
  });

  it("stores and indexes a new eligible action", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("INDEXED");
    const upsert = mocks.txUpsert.mock.calls[0][0];
    expect(upsert.where).toEqual({ actionId: "a1" });
    expect(upsert.create).toMatchObject({
      actionId: "a1", plantId: "p1", sourceType: "COMMUNICATION", actionCode: "LIS-0012", status: "CLOSED",
      originLabel: "Near miss", areaName: "Stamping", workstationName: "Line 2", actionClosedAt: new Date("2026-12-01T10:00:00Z"),
    });
    expect(upsert.create.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.embed).toHaveBeenCalledTimes(1);
    expect(mocks.executeRaw).toHaveBeenCalled();
    const nullOut = mocks.txExecuteRaw.mock.calls[0][0];
    expect(nullOut.strings.join("?")).toContain('"embedding" = NULL');
    const finalSql = mocks.executeRaw.mock.calls[0][0];
    expect(finalSql.strings.join("?")).toContain('"contentHash"');
  });

  it("only refreshes simple fields when the content did not change and it is indexed", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    await syncActionKnowledge("a1");
    const hash = mocks.txUpsert.mock.calls[0][0].create.contentHash;
    vi.clearAllMocks();
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue({ contentHash: hash, indexedAt: new Date(), embeddingModel: "text-embedding-3-small" });
    await expect(syncActionKnowledge("a1")).resolves.toBe("UNCHANGED");
    expect(mocks.entryUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.embed).not.toHaveBeenCalled();
  });

  it("reindexes when the content changed", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue({ contentHash: "0".repeat(64), indexedAt: new Date(), embeddingModel: "text-embedding-3-small" });
    await expect(syncActionKnowledge("a1")).resolves.toBe("INDEXED");
    expect(mocks.txUpsert.mock.calls[0][0].update).toMatchObject({ embeddingModel: null, indexedAt: null });
    expect(mocks.embed).toHaveBeenCalledTimes(1);
    expect(mocks.txExecuteRaw).toHaveBeenCalledTimes(1);
    expect(mocks.txExecuteRaw.mock.calls[0][0].strings.join("?")).toContain('"embedding" = NULL');
  });

  it("reindexes when the embedding model changed", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    await syncActionKnowledge("a1");
    const hash = mocks.txUpsert.mock.calls[0][0].create.contentHash;
    vi.clearAllMocks();
    mocks.txUpsert.mockResolvedValue({});
    mocks.txExecuteRaw.mockResolvedValue(1);
    mocks.executeRaw.mockResolvedValue(1);
    mocks.sanitize.mockImplementation((v: string) => v);
    mocks.embed.mockResolvedValue([[0.1]]);
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue({ contentHash: hash, indexedAt: new Date(), embeddingModel: "old-model" });
    await expect(syncActionKnowledge("a1")).resolves.toBe("INDEXED");
    expect(mocks.entryUpdate).not.toHaveBeenCalled();
    expect(mocks.embed).toHaveBeenCalledTimes(1);
  });

  it("returns SUPERSEDED when the guarded write touched no rows", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    mocks.executeRaw.mockResolvedValue(0);
    await expect(syncActionKnowledge("a1")).resolves.toBe("SUPERSEDED");
  });

  it("throws on an empty embedding response", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    mocks.embed.mockResolvedValue([[]]);
    await expect(syncActionKnowledge("a1")).rejects.toThrow("Empty embedding response");
  });

  it("stores without embedding when the sanitized text is empty", async () => {
    mocks.sanitize.mockReturnValue("");
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("STORED_WITHOUT_EMBEDDING");
    expect(mocks.embed).not.toHaveBeenCalled();
  });

  it("caps the text sent to the embedding provider", async () => {
    mocks.sanitize.mockReturnValue("x".repeat(ACTION_KNOWLEDGE_EMBEDDING_MAX_CHARS + 2_000));
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("INDEXED");
    expect(mocks.embed.mock.calls[0][0][0]).toHaveLength(ACTION_KNOWLEDGE_EMBEDDING_MAX_CHARS);
  });

  it("stores without embedding when there is no AI key", async () => {
    mocks.env.OPENAI_API_KEY = undefined;
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("STORED_WITHOUT_EMBEDDING");
    expect(mocks.embed).not.toHaveBeenCalled();
  });

  it("rethrows embedding errors so the queue retries", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    mocks.embed.mockRejectedValue(new Error("503"));
    await expect(syncActionKnowledge("a1")).rejects.toThrow("503");
  });

  it("uses the first linked SMAT audit as context and never selects owner names", async () => {
    mocks.actionFindUnique.mockResolvedValue(action({
      sourceType: "SMAT",
      communication: null,
      smatLinks: [{ smatAudit: { areaExamined: "Warehouse", locationExamined: "Dock 3", notes: "Pallets too high" } }],
    }));
    mocks.entryFindUnique.mockResolvedValue(null);
    await syncActionKnowledge("a1");
    expect(mocks.txUpsert.mock.calls[0][0].create).toMatchObject({ originLabel: "SMAT", areaName: "Warehouse", workstationName: "Dock 3" });
    const select = mocks.actionFindUnique.mock.calls[0][0].select;
    expect(Object.keys(select).sort()).toEqual([
      "closedAt", "closureComment", "communication", "createdAt", "description", "id", "manualOrigin",
      "plant", "plantId", "sequenceNumber", "smatLinks", "sourceType", "status", "title",
    ]);
    expect(select.ownerUser).toBeUndefined();
    expect(select.coOwners).toBeUndefined();
    expect(select.closedByUser).toBeUndefined();
  });
});
