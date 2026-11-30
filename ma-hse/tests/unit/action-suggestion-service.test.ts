import { ActionSuggestionStatus } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => {
  const client = {
    sEWO: { findFirst: vi.fn() },
    communication: { findFirst: vi.fn() },
    userPlantRole: { findFirst: vi.fn() },
    actionSuggestion: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation(async (operation: (tx: typeof client) => unknown) => operation(client));
  return { prisma: client };
});
const retrievalMock = vi.hoisted(() => ({
  findSimilarKnowledgeDocumentIds: vi.fn(),
  findKnowledgeDocumentIdsByCauseCodes: vi.fn(),
  loadKnowledgeCandidateDocuments: vi.fn(),
}));
const actionServiceMock = vi.hoisted(() => {
  class ActionValidationError extends Error {
    constructor(public readonly code: string, message: string, public readonly status = 422) {
      super(message);
    }
  }
  return { ActionService: { create: vi.fn() }, ActionValidationError };
});
const loggerMock = vi.hoisted(() => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("@/lib/prisma", () => prismaMock);
vi.mock("@/lib/audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/lib/logger", () => loggerMock);
vi.mock("@/lib/services/incident-knowledge-retrieval", () => retrievalMock);
vi.mock("@/lib/services/action-service", () => actionServiceMock);
vi.mock("@/lib/services/action-suggestion-drafter", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/services/action-suggestion-drafter")>();
  return { ...original, anthropicSuggestionDrafter: vi.fn() };
});

import {
  ActionSuggestionError,
  actionSuggestionErrorStatus,
  decideActionSuggestion,
  generateActionSuggestions,
} from "@/lib/services/action-suggestion-service";

const OWNER = "22222222-2222-4222-8222-222222222222";
const SEWO_ID = "33333333-3333-4333-8333-333333333333";

const sewoRow = {
  id: SEWO_ID, codigoSewo: "S-1", eventClassification: "Near miss", whereText: "Press line", howText: "Hand near press",
  whichText: "Feeding", immediateCorrectiveActionText: "Stopped the press", templateData: { analysisText: "Guard missing" },
  causeSelections: [
    { selected: true, isRootCause: true, causeItem: { label: "6.5 Failure / breakage" } },
    { selected: true, isRootCause: false, causeItem: { label: "1.1 Not a root cause" } },
  ],
  actions: [{ title: "Existing measure" }], actionLinks: [],
};

function suggestionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "sug-1", plantId: "plant-1", sewoId: SEWO_ID, communicationId: null, title: "Install guard",
    description: "Fit a fixed guard on the feeding area.", category: "CORRECTIVE", rationale: "Worked in Plant 2.",
    score: 0.6, status: ActionSuggestionStatus.PENDING, decisionReason: null, createdActionId: null,
    createdAt: new Date("2026-11-22T10:00:00.000Z"), sources: [],
    ...overrides,
  };
}

beforeEach(() => {
  prismaMock.prisma.sEWO.findFirst.mockResolvedValue(sewoRow);
  prismaMock.prisma.actionSuggestion.findMany.mockResolvedValue([suggestionRow()]);
  prismaMock.prisma.actionSuggestion.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.prisma.actionSuggestion.create.mockResolvedValue({ id: "sug-1" });
  retrievalMock.findSimilarKnowledgeDocumentIds.mockResolvedValue([{ documentId: "doc-1", similarity: 0.8 }]);
  retrievalMock.findKnowledgeDocumentIdsByCauseCodes.mockResolvedValue([]);
  retrievalMock.loadKnowledgeCandidateDocuments.mockResolvedValue([{
    documentId: "doc-1", recordId: "rec-1", sourceType: "CURRENT_SEWO", plantId: "plant-2", plantName: "Plant 2",
    code: "S-9", confirmedCauseCodes: ["6-5-failure-breakage"],
    actions: [{ id: "ka-1", description: "Install a fixed guard", actionType: "CORRECTIVE", status: "COMPLETED" }],
  }]);
});
afterEach(() => vi.clearAllMocks());

describe("generateActionSuggestions", () => {
  it("drafts from ranked candidates, expires previous pending suggestions and stores sources", async () => {
    const drafter = vi.fn().mockResolvedValue([
      { title: "Install guard", description: "Fit a fixed guard on the feeding area.", category: "CORRECTIVE", rationale: "Worked in Plant 2.", sourceCandidateIds: ["ka-1"] },
      { title: "Existing measure", description: "Duplicate of an action already on the case.", category: "CORRECTIVE", rationale: "Duplicate.", sourceCandidateIds: ["ka-1"] },
    ]);

    const result = await generateActionSuggestions({
      plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter,
    });

    expect(retrievalMock.findKnowledgeDocumentIdsByCauseCodes).toHaveBeenCalledWith(expect.objectContaining({
      causeCodes: ["6-5-failure-breakage"], excludeSewoId: SEWO_ID,
    }));
    expect(drafter.mock.calls[0][0].candidates).toEqual([
      { id: "ka-1", measure: "Install a fixed guard", sourceLabel: "Plant 2 · S-9", matchedCause: true },
    ]);
    expect(prismaMock.prisma.actionSuggestion.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sewoId: SEWO_ID, status: ActionSuggestionStatus.PENDING }),
      data: { status: ActionSuggestionStatus.EXPIRED },
    }));
    expect(prismaMock.prisma.actionSuggestion.create).toHaveBeenCalledTimes(1);
    const created = prismaMock.prisma.actionSuggestion.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ title: "Install guard", trigger: "MANUAL", plantId: "plant-1", sewoId: SEWO_ID });
    expect(created.sources.create[0]).toMatchObject({ incidentKnowledgeActionId: "ka-1", sourcePlantName: "Plant 2", sourceCode: "S-9", matchedCauseCode: "6-5-failure-breakage" });
    expect(result.notice).toBeNull();
  });

  it("creates nothing and explains when no similar case exists", async () => {
    retrievalMock.findSimilarKnowledgeDocumentIds.mockResolvedValue([]);
    retrievalMock.loadKnowledgeCandidateDocuments.mockResolvedValue([]);
    const drafter = vi.fn();

    const result = await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(drafter).not.toHaveBeenCalled();
    expect(prismaMock.prisma.actionSuggestion.create).not.toHaveBeenCalled();
    expect(result).toEqual({ suggestions: [], notice: "NO_SIMILAR_CASES" });
  });

  it("keeps existing suggestions when the AI is unavailable", async () => {
    const { SuggestionDrafterUnavailableError } = await import("@/lib/services/action-suggestion-drafter");
    const drafter = vi.fn().mockRejectedValue(new SuggestionDrafterUnavailableError("down"));

    const result = await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(prismaMock.prisma.actionSuggestion.updateMany).not.toHaveBeenCalled();
    expect(result.notice).toBe("AI_UNAVAILABLE");
  });

  it("treats an empty draft list like an unavailable AI and keeps existing suggestions", async () => {
    const drafter = vi.fn().mockResolvedValue([]);

    const result = await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(prismaMock.prisma.actionSuggestion.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.prisma.actionSuggestion.create).not.toHaveBeenCalled();
    expect(result.notice).toBe("AI_UNAVAILABLE");
  });

  it("keeps suggestions when semantic search is down and no cause match exists", async () => {
    retrievalMock.findSimilarKnowledgeDocumentIds.mockRejectedValue(new Error("pgvector down"));
    retrievalMock.loadKnowledgeCandidateDocuments.mockResolvedValue([]);
    const drafter = vi.fn();

    const result = await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(drafter).not.toHaveBeenCalled();
    expect(prismaMock.prisma.actionSuggestion.updateMany).not.toHaveBeenCalled();
    expect(result.notice).toBe("SEMANTIC_UNAVAILABLE");
    expect(loggerMock.logger.warn).toHaveBeenCalledWith({ err: expect.any(Error) }, "action_suggestion_semantic_search_failed");
  });

  it("derives root causes from templateData.rootCauseDetails when causeSelections is empty (live S-EWO form)", async () => {
    prismaMock.prisma.sEWO.findFirst.mockResolvedValue({
      ...sewoRow,
      causeSelections: [],
      templateData: {
        analysisText: "Guard missing",
        rootCauseDetails: [
          { label: "6.5 Failure / breakage", isRootCause: true, comment: "Guard bolt sheared" },
          { label: "3.2 Training", isRootCause: false, comment: "" },
        ],
      },
    });
    const drafter = vi.fn().mockResolvedValue([]);

    await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(retrievalMock.findKnowledgeDocumentIdsByCauseCodes).toHaveBeenCalledWith(expect.objectContaining({
      causeCodes: ["6-5-failure-breakage"],
    }));
    const summary: string = drafter.mock.calls[0][0].caseSummary;
    expect(summary).toContain("Root causes: 6.5 Failure / breakage");
    expect(summary).not.toContain("3.2 Training");
  });

  it("uses only selected root-cause selections as a fallback", async () => {
    const drafter = vi.fn().mockResolvedValue([]);

    await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(retrievalMock.findKnowledgeDocumentIdsByCauseCodes).toHaveBeenCalledWith(expect.objectContaining({
      causeCodes: ["6-5-failure-breakage"],
    }));
    expect(drafter.mock.calls[0][0].caseSummary).not.toContain("Not a root cause");
  });

  it("never sends clinical data in the case summary to the drafter", async () => {
    prismaMock.prisma.sEWO.findFirst.mockResolvedValue({
      ...sewoRow,
      howText: "Hand near press. Diagnosis fractured left wrist",
      templateData: { analysisText: "Guard missing; medical treatment at the local hospital" },
    });
    const drafter = vi.fn().mockResolvedValue([]);

    await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    const summary: string = drafter.mock.calls[0][0].caseSummary;
    expect(summary).toContain("What happened: Hand near press. [REDACTED_HEALTH_DATA]");
    expect(summary).not.toContain("fractured");
    expect(summary).not.toContain("hospital");
  });

  it("reports NO_NEW_MEASURES when every draft duplicates an existing action", async () => {
    const drafter = vi.fn().mockResolvedValue([
      { title: "Existing measure", description: "Dup.", category: "CORRECTIVE", rationale: "Dup.", sourceCandidateIds: ["ka-1"] },
    ]);

    const result = await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(prismaMock.prisma.actionSuggestion.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.prisma.actionSuggestion.create).not.toHaveBeenCalled();
    expect(result.notice).toBe("NO_NEW_MEASURES");
  });

  it("skips drafts whose sources cannot be resolved", async () => {
    const drafter = vi.fn().mockResolvedValue([
      { title: "Ghost measure", description: "No source.", category: "CORRECTIVE", rationale: "None.", sourceCandidateIds: ["unknown-id"] },
    ]);

    await generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter });

    expect(prismaMock.prisma.actionSuggestion.create).not.toHaveBeenCalled();
  });

  it("fails for a case outside the plant", async () => {
    prismaMock.prisma.sEWO.findFirst.mockResolvedValue(null);
    await expect(generateActionSuggestions({ plantId: "plant-1", actorUserId: "user-1", locale: "pt", target: { sewoId: SEWO_ID }, drafter: vi.fn() }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("decideActionSuggestion", () => {
  beforeEach(() => {
    prismaMock.prisma.actionSuggestion.findFirst.mockResolvedValue(suggestionRow());
    prismaMock.prisma.userPlantRole.findFirst.mockResolvedValue({ userId: OWNER });
  });

  it("rejects with a reason", async () => {
    await decideActionSuggestion({ plantId: "plant-1", actorUserId: "user-1", suggestionId: "sug-1", decision: { decision: "REJECT", reason: "Already done" } });
    expect(prismaMock.prisma.actionSuggestion.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "sug-1", plantId: "plant-1", status: ActionSuggestionStatus.PENDING },
      data: expect.objectContaining({ status: ActionSuggestionStatus.REJECTED, decisionReason: "Already done", decidedByUserId: "user-1" }),
    }));
  });

  it("accepts with edits: creates the action on the S-EWO and marks the suggestion EDITED", async () => {
    actionServiceMock.ActionService.create.mockResolvedValue({ id: "action-9", idempotency: { reusedExistingAction: false } });

    await decideActionSuggestion({
      plantId: "plant-1", actorUserId: "user-1", suggestionId: "sug-1",
      decision: { decision: "ACCEPT", title: "Install guard on press 3", priority: "HIGH", ownerUserId: OWNER, dueDate: new Date("2026-12-31T00:00:00.000Z") },
    });

    expect(actionServiceMock.ActionService.create).toHaveBeenCalledWith(expect.objectContaining({
      plantId: "plant-1",
      payload: expect.objectContaining({ sourceType: "SEWO", sewoId: SEWO_ID, title: "Install guard on press 3", priority: "HIGH", ownerUserId: OWNER }),
    }));
    expect(prismaMock.prisma.actionSuggestion.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: ActionSuggestionStatus.EDITED }),
    }));
    expect(prismaMock.prisma.actionSuggestion.update).toHaveBeenCalledWith({ where: { id: "sug-1" }, data: { createdActionId: "action-9" } });
  });

  it("refuses an owner outside the plant and already-decided suggestions", async () => {
    prismaMock.prisma.userPlantRole.findFirst.mockResolvedValue(null);
    await expect(decideActionSuggestion({
      plantId: "plant-1", actorUserId: "user-1", suggestionId: "sug-1",
      decision: { decision: "ACCEPT", priority: "MEDIUM", ownerUserId: OWNER, dueDate: new Date("2026-12-31T00:00:00.000Z") },
    })).rejects.toBeInstanceOf(ActionSuggestionError);

    prismaMock.prisma.actionSuggestion.findFirst.mockResolvedValue(suggestionRow({ status: ActionSuggestionStatus.REJECTED }));
    await expect(decideActionSuggestion({ plantId: "plant-1", actorUserId: "user-1", suggestionId: "sug-1", decision: { decision: "REJECT", reason: "No" } }))
      .rejects.toMatchObject({ code: "NOT_PENDING" });
  });

  it("returns the suggestion to PENDING when the communication already has an open action", async () => {
    prismaMock.prisma.actionSuggestion.findFirst.mockResolvedValue(suggestionRow({ sewoId: null, communicationId: "44444444-4444-4444-8444-444444444444" }));
    prismaMock.prisma.communication.findFirst.mockResolvedValue({ id: "44444444-4444-4444-8444-444444444444" });
    actionServiceMock.ActionService.create.mockResolvedValue({ id: "action-existing", idempotency: { reusedExistingAction: true } });

    await expect(decideActionSuggestion({
      plantId: "plant-1", actorUserId: "user-1", suggestionId: "sug-1",
      decision: { decision: "ACCEPT", priority: "MEDIUM", ownerUserId: OWNER, dueDate: new Date("2026-12-31T00:00:00.000Z") },
    })).rejects.toMatchObject({ code: "ACTION_EXISTS" });
    expect(prismaMock.prisma.actionSuggestion.updateMany).toHaveBeenLastCalledWith({
      where: { id: "sug-1", status: ActionSuggestionStatus.ACCEPTED, createdActionId: null },
      data: { status: ActionSuggestionStatus.PENDING, decidedByUserId: null, decidedAt: null },
    });
  });

  it("maps an ActionValidationError from ActionService.create to TARGET_NOT_LINKABLE and releases the claim", async () => {
    actionServiceMock.ActionService.create.mockRejectedValue(
      new actionServiceMock.ActionValidationError("INVALID_SEWO", "Select an existing S-EWO record for this plant."),
    );

    await expect(decideActionSuggestion({
      plantId: "plant-1", actorUserId: "user-1", suggestionId: "sug-1",
      decision: { decision: "ACCEPT", priority: "MEDIUM", ownerUserId: OWNER, dueDate: new Date("2026-12-31T00:00:00.000Z") },
    })).rejects.toMatchObject({ code: "TARGET_NOT_LINKABLE", message: "Select an existing S-EWO record for this plant." });
    expect(prismaMock.prisma.actionSuggestion.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { status: ActionSuggestionStatus.PENDING, decidedByUserId: null, decidedAt: null },
    }));
    expect(actionSuggestionErrorStatus("TARGET_NOT_LINKABLE")).toBe(422);
  });

  it("maps an invalid action payload (ZodError) to INVALID_ACTION (422) and releases the claim", async () => {
    const error = await decideActionSuggestion({
      plantId: "plant-1", actorUserId: "user-1", suggestionId: "sug-1",
      decision: { decision: "ACCEPT", title: "ab", priority: "MEDIUM", ownerUserId: OWNER, dueDate: new Date("2026-12-31T00:00:00.000Z") },
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ActionSuggestionError);
    expect(error).toMatchObject({ code: "INVALID_ACTION" });
    expect(actionSuggestionErrorStatus("INVALID_ACTION")).toBe(422);
    expect(actionServiceMock.ActionService.create).not.toHaveBeenCalled();
    expect(prismaMock.prisma.actionSuggestion.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { status: ActionSuggestionStatus.PENDING, decidedByUserId: null, decidedAt: null },
    }));
  });
});
