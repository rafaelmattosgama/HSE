import { beforeEach, describe, expect, it, vi } from "vitest";

// The real job builder is used; only the BullMQ queue is mocked.
vi.unmock("@/lib/services/action-knowledge-queue");

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  queryRaw: vi.fn(),
  addBulk: vi.fn(),
  env: { OPENAI_API_KEY: "sk-test" as string | undefined, OPENAI_EMBEDDING_MODEL: "embed-model-x" },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { action: { findMany: mocks.findMany }, $queryRaw: mocks.queryRaw },
}));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/jobs/queues", () => ({ actionKnowledgeSyncQueue: { addBulk: mocks.addBulk } }));

import {
  findActionKnowledgeDrift,
  planActionKnowledgeBackfill,
  reconcileActionKnowledge,
} from "@/lib/services/action-knowledge-reconcile";

const good = { title: "Guarda de proteção instalada", description: "Instalada guarda fixa na prensa para evitar contacto" };

describe("action knowledge reconcile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.OPENAI_API_KEY = "sk-test";
    mocks.findMany.mockResolvedValue([]);
    mocks.queryRaw.mockResolvedValue([]);
  });

  it("plans the backfill and counts exclusions by reason", () => {
    const plan = planActionKnowledgeBackfill([
      { id: "a1", sourceType: "COMMUNICATION", status: "ONGOING", ...good },
      { id: "a2", sourceType: "SMAT", status: "CLOSED", ...good },
      { id: "a3", sourceType: "MANUAL", status: "OPEN", ...good },
      { id: "a4", sourceType: "SEWO", status: "CLOSED", ...good },
      { id: "a5", sourceType: "COMMUNICATION", status: "CLOSED", title: "Ok", description: "Feito" },
      { id: "a6", sourceType: "MANUAL", status: "CLOSED", ...good },
    ]);
    expect(plan.eligible).toEqual(["a1", "a2", "a6"]);
    expect(plan.excluded).toEqual({ SOURCE: 1, STATUS: 1, QUALITY: 1 });
  });

  it("merges missing entries and drifted ids, dedupes and limits", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "m1", sourceType: "MANUAL", status: "CLOSED", ...good },
      { id: "m2", sourceType: "MANUAL", status: "CLOSED", title: "Ok", description: "Feito" },
    ]);
    mocks.queryRaw.mockResolvedValue([{ actionId: "d1" }, { actionId: "m1" }, { actionId: "d2" }]);

    expect(await findActionKnowledgeDrift()).toEqual(["m1", "d1", "d2"]);
    expect(await findActionKnowledgeDrift(2)).toEqual(["m1", "d1"]);
    expect(mocks.findMany.mock.calls[0][0].where.knowledgeEntry).toEqual({ is: null });
  });

  it("only checks indexedAt when an OpenAI key is configured", async () => {
    await findActionKnowledgeDrift();
    const withKey = mocks.queryRaw.mock.calls[0][0];
    expect(withKey.strings.join("?")).toContain("indexedAt");
    expect(withKey.strings.join("?")).toContain('e."embeddingModel" IS DISTINCT FROM ?');
    expect(withKey.values).toContain("embed-model-x");
    expect(withKey.strings.join("?")).toMatch(/ORDER BY e\."updatedAt" ASC\s+LIMIT/);

    mocks.env.OPENAI_API_KEY = undefined;
    await findActionKnowledgeDrift();
    expect(mocks.queryRaw.mock.calls[1][0].strings.join("?")).not.toContain("indexedAt");
    expect(mocks.queryRaw.mock.calls[1][0].strings.join("?")).not.toContain("embeddingModel");
  });

  it("binds the limit and the eligible statuses and sources as SQL values", async () => {
    await findActionKnowledgeDrift(7);
    const values = mocks.queryRaw.mock.calls[0][0].values;
    expect(values).toEqual(expect.arrayContaining(["ONGOING", "CLOSED", "COMMUNICATION", "SMAT", "MANUAL", 7]));
  });

  it("queues the drifted ids and reports the count", async () => {
    mocks.queryRaw.mockResolvedValue([{ actionId: "d1" }, { actionId: "d2" }]);
    mocks.addBulk.mockResolvedValue([]);
    expect(await reconcileActionKnowledge()).toEqual({ enqueued: 2 });
    expect(mocks.addBulk).toHaveBeenCalledTimes(1);
    expect(mocks.addBulk.mock.calls[0][0].map((job: { data: { actionId: string } }) => job.data.actionId)).toEqual(["d1", "d2"]);
  });

  it("propagates queue errors so BullMQ retries the reconcile job", async () => {
    mocks.queryRaw.mockResolvedValue([{ actionId: "d1" }]);
    mocks.addBulk.mockRejectedValue(new Error("redis down"));
    await expect(reconcileActionKnowledge()).rejects.toThrow("redis down");
  });

  it("does not touch the queue when nothing drifted", async () => {
    expect(await reconcileActionKnowledge()).toEqual({ enqueued: 0 });
    expect(mocks.addBulk).not.toHaveBeenCalled();
  });
});
