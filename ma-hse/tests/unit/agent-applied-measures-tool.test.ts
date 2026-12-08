import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentToolContext } from "@/lib/agent/permissions";

const plantMock = vi.hoisted(() => ({ findPlantByCode: vi.fn() }));
const retrievalMock = vi.hoisted(() => ({
  findSimilarActionKnowledge: vi.fn(),
  searchActionKnowledgeText: vi.fn(),
  loadAppliedMeasures: vi.fn(),
}));
const agentAuditMock = vi.hoisted(() => ({ writeAgentAuditEvent: vi.fn(async () => ({})) }));
const loggerMock = vi.hoisted(() => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

vi.mock("@/lib/services/action-knowledge-retrieval", () => retrievalMock);
vi.mock("@/lib/agent/audit", () => agentAuditMock);
vi.mock("@/lib/agent/guardrails", () => ({ recordAgentToolCallOrBlock: vi.fn(async () => ({ allowed: true, count: 1 })) }));
vi.mock("@/lib/logger", () => loggerMock);
vi.mock("@/lib/auth/session", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@/lib/plant", () => plantMock);
vi.mock("@/lib/services/incident-knowledge-privacy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/incident-knowledge-privacy")>();
  return { ...actual, sanitizeIncidentKnowledgeEmbeddingText: vi.fn(actual.sanitizeIncidentKnowledgeEmbeddingText) };
});

import { createAppliedMeasureTools } from "@/lib/agent/tools/applied-measures";
import { sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";

function context(role: RoleCode): AgentToolContext {
  return {
    session: {
      user: {
        id: "user-1",
        name: "User One",
        email: "user@example.com",
        image: null,
        language: "pt",
        mustChangePassword: false,
        plantRoles: [{ plantId: "plant-1", plantCode: "pl01", role }],
      },
      expires: "2099-01-01T00:00:00.000Z",
    },
    userId: "user-1",
    plantId: "plant-1",
    plantCode: "pl01",
    role,
  } as AgentToolContext;
}

function getTool(role: RoleCode = RoleCode.N0_ADMIN) {
  const selected = createAppliedMeasureTools(context(role)).find((item) => item.name === "find_applied_measures");
  if (!selected) throw new Error("Tool not found");
  return selected as unknown as {
    invoke: (details: unknown, input: string) => Promise<unknown>;
  };
}

function measure(plantCode: string, actionId = "act-1") {
  return {
    actionId,
    plantId: `id-${plantCode}`,
    plantCode,
    plantName: `Plant ${plantCode}`,
    actionCode: "A-1",
    sourceType: "SMAT",
    status: "CLOSED",
    originLabel: "SMAT audit",
    measureText: "Install a guard on the press.",
    closureText: "Guard installed.",
    contextText: "Finding: missing guard.",
    areaName: "Press shop",
    workstationName: "Press 3",
    actionCreatedAt: new Date("2026-01-10T00:00:00.000Z"),
    actionClosedAt: new Date("2026-02-01T00:00:00.000Z"),
  };
}

const invoke = (role: RoleCode, input: Record<string, unknown>) =>
  getTool(role).invoke(null, JSON.stringify({ query: "missing press guard", ...input }));

describe("agent applied measures tool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    plantMock.findPlantByCode.mockResolvedValue({ id: "plant-2", code: "pl02" });
    retrievalMock.findSimilarActionKnowledge.mockResolvedValue([{ actionId: "act-1", similarity: 0.8 }]);
    retrievalMock.searchActionKnowledgeText.mockResolvedValue(["act-1"]);
    retrievalMock.loadAppliedMeasures.mockResolvedValue([measure("pl01")]);
  });

  it.each([RoleCode.N0_ADMIN, RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("returns results for %s", async (role) => {
    const result = await invoke(role, {});
    expect(result).toMatchObject({ ok: true, data: { results: [expect.objectContaining({ measure: "Install a guard on the press.", createdAt: "2026-01-10", closedAt: "2026-02-01" })] } });
  });

  it.each([RoleCode.N2_PLANT_MANAGER, RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR])("refuses %s before searching", async (role) => {
    const result = await invoke(role, {});
    expect(result).toMatchObject({ ok: false, errorCode: "FORBIDDEN" });
    expect(retrievalMock.findSimilarActionKnowledge).not.toHaveBeenCalled();
    expect(retrievalMock.loadAppliedMeasures).not.toHaveBeenCalled();
  });

  it("uses semantic search first and falls back to text search when it throws", async () => {
    const ok = await invoke(RoleCode.N0_ADMIN, {});
    expect(ok).toMatchObject({ ok: true, data: { semanticUnavailable: false } });
    expect(retrievalMock.searchActionKnowledgeText).not.toHaveBeenCalled();

    retrievalMock.findSimilarActionKnowledge.mockRejectedValue(new Error("no embeddings"));
    const fallback = await invoke(RoleCode.N0_ADMIN, {});
    expect(fallback).toMatchObject({ ok: true, data: { semanticUnavailable: true } });
    expect(retrievalMock.searchActionKnowledgeText).toHaveBeenCalledOnce();
    expect(retrievalMock.loadAppliedMeasures).toHaveBeenLastCalledWith(["act-1"]);
  });

  it("passes plant, origin and status filters to the search", async () => {
    await invoke(RoleCode.N0_ADMIN, { plantCode: "pl02", origin: "SMAT", status: "CLOSED" });
    expect(plantMock.findPlantByCode).toHaveBeenCalledWith("pl02");
    expect(retrievalMock.findSimilarActionKnowledge).toHaveBeenCalledWith(expect.objectContaining({
      filters: { plantId: "plant-2", sourceType: "SMAT", status: "CLOSED" },
    }));
  });

  it("returns a user error for an unknown plant code", async () => {
    plantMock.findPlantByCode.mockResolvedValue(null);
    const result = await invoke(RoleCode.N0_ADMIN, { plantCode: "nope" });
    expect(result).toMatchObject({ ok: false, errorCode: "AGENT_TOOL_USER_ERROR", message: "Unknown plant code." });
    expect(retrievalMock.findSimilarActionKnowledge).not.toHaveBeenCalled();
  });

  it("resolves an upper-case plant code through findPlantByCode", async () => {
    await invoke(RoleCode.N0_ADMIN, { plantCode: "PL02" });
    expect(plantMock.findPlantByCode).toHaveBeenCalledWith("PL02");
    expect(retrievalMock.findSimilarActionKnowledge).toHaveBeenCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ plantId: "plant-2" }),
    }));
  });

  it("sanitizes the query before both the semantic search and the text fallback", async () => {
    const query = "missing press guard, contact john.doe@example.com or +351 912 345 678";
    retrievalMock.findSimilarActionKnowledge.mockRejectedValue(new Error("no embeddings"));
    await invoke(RoleCode.N0_ADMIN, { query });
    const semanticText = (retrievalMock.findSimilarActionKnowledge.mock.calls[0][0] as { text: string }).text;
    const fallbackText = (retrievalMock.searchActionKnowledgeText.mock.calls[0][0] as { query: string }).query;
    for (const text of [semanticText, fallbackText]) {
      expect(text).toContain("press guard");
      expect(text).not.toContain("john.doe@example.com");
      expect(text).not.toContain("912");
    }
    expect(loggerMock.logger.warn).toHaveBeenCalledWith({ err: expect.any(Error) }, "agent_applied_measures_semantic_search_failed");
  });

  it("returns an empty result with a notice when nothing is left after sanitizing", async () => {
    vi.mocked(sanitizeIncidentKnowledgeEmbeddingText).mockReturnValueOnce(null);
    const result = await invoke(RoleCode.N0_ADMIN, { query: "john.doe@example.com" });
    expect(result).toMatchObject({ ok: true, data: { results: [], semanticUnavailable: false, notice: expect.any(String), disclaimer: expect.stringContaining("no confirmed root causes") } });
    expect(retrievalMock.findSimilarActionKnowledge).not.toHaveBeenCalled();
    expect(retrievalMock.searchActionKnowledgeText).not.toHaveBeenCalled();
  });

  it("rejects a limit above 10 and defaults to 5", async () => {
    // The SDK turns schema violations into an error message instead of running the tool.
    const rejected = await invoke(RoleCode.N0_ADMIN, { limit: 11 });
    expect(rejected).not.toMatchObject({ ok: true });
    expect(retrievalMock.findSimilarActionKnowledge).not.toHaveBeenCalled();

    await invoke(RoleCode.N0_ADMIN, { limit: 10 });
    expect(retrievalMock.findSimilarActionKnowledge).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 10 }));

    await invoke(RoleCode.N0_ADMIN, {});
    expect(retrievalMock.findSimilarActionKnowledge).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }));
  });

  it("skips a search that is only a personal name", async () => {
    const result = await invoke(RoleCode.N0_ADMIN, { query: "Maria Lopes" });
    expect(result).toMatchObject({ ok: true, data: { results: [], notice: expect.stringContaining("skipped for privacy") } });
    expect(retrievalMock.findSimilarActionKnowledge).not.toHaveBeenCalled();
    expect(retrievalMock.searchActionKnowledgeText).not.toHaveBeenCalled();
  });

  it.each([RoleCode.N0_ADMIN, RoleCode.N1_CORPORATE])("links every plant's action for %s", async (role) => {
    retrievalMock.loadAppliedMeasures.mockResolvedValue([measure("pl09", "act-9")]);
    const result = await invoke(role, {});
    expect(result).toMatchObject({ data: { results: [expect.objectContaining({ actionUrl: "/app/pl09/actions/act-9" })] } });
  });

  it("links an N3 only to the plants in its roles", async () => {
    retrievalMock.loadAppliedMeasures.mockResolvedValue([measure("pl01", "act-1"), measure("pl02", "act-2")]);
    const result = await invoke(RoleCode.N3_SAFETY, {}) as { data: { results: Array<{ actionUrl: string | null }> } };
    expect(result.data.results.map((entry) => entry.actionUrl)).toEqual(["/app/pl01/actions/act-1", null]);
  });

  it("states that these are applied measures without confirmed root causes", async () => {
    const result = await invoke(RoleCode.N0_ADMIN, {});
    expect(result).toMatchObject({ data: { disclaimer: expect.stringContaining("no confirmed root causes") } });
  });
});
