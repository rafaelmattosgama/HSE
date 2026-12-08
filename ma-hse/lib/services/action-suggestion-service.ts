import {
  ActionCategory,
  ActionPriority,
  ActionSuggestionStatus,
  ActionSuggestionTrigger,
  IncidentKnowledgeSourceType,
  type ActionStatus,
  type Prisma,
} from "@prisma/client";
import { ZodError } from "zod";
import {
  APPLIED_MEASURE_STATUS_WEIGHT,
  normalizeMeasureText,
  rankMeasureCandidates,
  scoreCandidate,
  type MeasureCandidate,
} from "@/lib/action-suggestion-scoring";
import { writeAuditLog } from "@/lib/audit";
import { LINKABLE_COMMUNICATION_STATUSES } from "@/lib/communication-status";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { sewoCauseCode } from "@/lib/sewo-cause-code";
import { ActionService, ActionValidationError } from "@/lib/services/action-service";
import { findSimilarActionKnowledge, loadAppliedMeasures } from "@/lib/services/action-knowledge-retrieval";
import {
  anthropicSuggestionDrafter,
  SuggestionDrafterUnavailableError,
  type SuggestionDrafter,
} from "@/lib/services/action-suggestion-drafter";
import {
  findKnowledgeDocumentIdsByCauseCodes,
  findSimilarKnowledgeDocumentIds,
  loadKnowledgeCandidateDocuments,
} from "@/lib/services/incident-knowledge-retrieval";
import { sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";
import { createActionInput } from "@/lib/validation/dtos";

// Phase + SUGGESTION_WEIGHTS (similarity/cause/effectiveness/adoption); "+am" = applied measures in the candidate pool.
export const GENERATOR_VERSION = "A1-w45.20.25.10+am";
const MAX_CANDIDATES_FOR_DRAFT = 8;
const RETRIEVAL_LIMIT = 10;

export type SuggestionTarget = { sewoId: string } | { communicationId: string };
export type SuggestionNotice = "NO_SIMILAR_CASES" | "SEMANTIC_UNAVAILABLE" | "AI_UNAVAILABLE" | "NO_NEW_MEASURES" | null;

export type ActionSuggestionView = {
  id: string;
  title: string;
  description: string;
  category: ActionCategory;
  rationale: string;
  score: number;
  status: ActionSuggestionStatus;
  decisionReason: string | null;
  createdActionId: string | null;
  createdAt: string;
  sources: Array<{ sourceCode: string | null; sourcePlantName: string; measureText: string; similarity: number; matchedCause: boolean; appliedStatus: ActionStatus | null }>;
};
export type GenerateSuggestionsResult = { suggestions: ActionSuggestionView[]; notice: SuggestionNotice };

export type ActionSuggestionErrorCode =
  | "NOT_FOUND"
  | "NOT_PENDING"
  | "INVALID_OWNER"
  | "ACTION_EXISTS"
  | "TARGET_NOT_LINKABLE"
  | "INVALID_ACTION";
export class ActionSuggestionError extends Error {
  constructor(public readonly code: ActionSuggestionErrorCode, message: string) {
    super(message);
  }
}
export function actionSuggestionErrorStatus(code: ActionSuggestionErrorCode) {
  if (code === "NOT_FOUND") return 404;
  return code === "INVALID_OWNER" || code === "TARGET_NOT_LINKABLE" || code === "INVALID_ACTION" ? 422 : 409;
}

type CaseContext = {
  target: SuggestionTarget;
  sewoId: string | null;
  excludeSewoId: string | null;
  summary: string;
  causeCodes: string[];
  existingTitles: Set<string>;
  caseActionIds: string[];
};

function targetWhere(target: SuggestionTarget) {
  return "sewoId" in target ? { sewoId: target.sewoId } : { communicationId: target.communicationId };
}

// Case text leaves MAxSafety for the AI drafter and the embedding provider: use the
// stricter embedding sanitizer (personal and health/clinical data redacted, spec §12).
function line(label: string, value: unknown) {
  const text = typeof value === "string" ? sanitizeIncidentKnowledgeEmbeddingText(value) : null;
  return text ? `${label}: ${text}` : null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Root-cause labels with the same precedence as causeRows in
 * incident-knowledge-sewo-sync-service: templateData.rootCauseDetails (the live
 * S-EWO form) wins when it has labelled entries; otherwise selected cause
 * selections. Only confirmed root causes are returned, sanitized exactly like the
 * sync does so that sewoCauseCode yields identical codes on both sides.
 */
function sewoRootCauseLabels(
  template: Record<string, unknown>,
  causeSelections: Array<{ selected: boolean; isRootCause: boolean; causeItem: { label: string } }>,
) {
  const details = Array.isArray(template.rootCauseDetails)
    ? template.rootCauseDetails.filter(isPlainRecord).filter((entry) => typeof entry.label === "string" && entry.label.trim())
    : [];
  const labels = details.length
    ? details.filter((entry) => entry.isRootCause === true).map((entry) => String(entry.label).trim())
    : causeSelections.filter((selection) => selection.selected && selection.isRootCause).map((selection) => selection.causeItem.label);
  return [...new Set(labels.flatMap((label) => sanitizeIncidentKnowledgeEmbeddingText(label) ?? []))];
}

async function loadCaseContext(plantId: string, target: SuggestionTarget): Promise<CaseContext> {
  if ("sewoId" in target) {
    const sewo = await prisma.sEWO.findFirst({
      where: { id: target.sewoId, plantId, deletedAt: null },
      select: {
        id: true, communicationId: true, codigoSewo: true, eventClassification: true, whereText: true, howText: true, whichText: true,
        immediateCorrectiveActionText: true, templateData: true,
        causeSelections: { select: { selected: true, isRootCause: true, causeItem: { select: { label: true } } } },
        actions: { select: { title: true } },
        actionLinks: { select: { action: { select: { title: true } } } },
      },
    });
    if (!sewo) throw new ActionSuggestionError("NOT_FOUND", "S-EWO not found for this plant");
    const template = isPlainRecord(sewo.templateData) ? sewo.templateData : {};
    const causeLabels = sewoRootCauseLabels(template, sewo.causeSelections);
    // Actions of the originating communication are created after its provisional S-EWO and are never
    // linked to it, so they must be excluded explicitly (as applied measures and as duplicate titles).
    const caseActions = await prisma.action.findMany({
      where: {
        OR: [
          { sewoId: sewo.id },
          { sewoLinks: { some: { sewoId: sewo.id } } },
          ...(sewo.communicationId ? [{ communicationId: sewo.communicationId }] : []),
        ],
      },
      select: { id: true, title: true },
    });
    return {
      target,
      sewoId: sewo.id,
      excludeSewoId: sewo.id,
      summary: [
        line("Event", sewo.eventClassification),
        line("Where", sewo.whereText),
        line("What happened", sewo.howText),
        line("Operation", sewo.whichText),
        line("Immediate action", sewo.immediateCorrectiveActionText),
        line("Analysis", template.analysisText),
        causeLabels.length ? `Root causes: ${causeLabels.join("; ")}` : null,
      ].filter(Boolean).join("\n"),
      causeCodes: [...new Set(causeLabels.flatMap((label) => sewoCauseCode(label) ?? []))],
      existingTitles: new Set([...sewo.actions, ...sewo.actionLinks.map((link) => link.action), ...caseActions].map((action) => normalizeMeasureText(action.title))),
      caseActionIds: caseActions.map((action) => action.id),
    };
  }

  const communication = await prisma.communication.findFirst({
    where: { id: target.communicationId, plantId, status: { in: [...LINKABLE_COMMUNICATION_STATUSES] } },
    select: { id: true, type: true, description: true, suggestedAction: true, actions: { select: { title: true } }, sewoRecords: { select: { id: true }, take: 1 } },
  });
  if (!communication) throw new ActionSuggestionError("NOT_FOUND", "Validated communication not found for this plant");
  const caseActions = await prisma.action.findMany({ where: { communicationId: communication.id }, select: { id: true } });
  return {
    target,
    sewoId: null,
    excludeSewoId: communication.sewoRecords[0]?.id ?? null,
    summary: [
      line("Event", communication.type),
      line("Description", communication.description),
      line("Suggested action", communication.suggestedAction),
    ].filter(Boolean).join("\n"),
    causeCodes: [],
    existingTitles: new Set(communication.actions.map((action) => normalizeMeasureText(action.title))),
    caseActionIds: caseActions.map((action) => action.id),
  };
}

const SUGGESTION_SELECT = {
  id: true, title: true, description: true, category: true, rationale: true, score: true, status: true,
  decisionReason: true, createdActionId: true, createdAt: true,
  sources: { select: { sourceCode: true, sourcePlantName: true, measureText: true, similarity: true, matchedCauseCode: true, sourceActionStatus: true } },
} satisfies Prisma.ActionSuggestionSelect;

function toView(row: Prisma.ActionSuggestionGetPayload<{ select: typeof SUGGESTION_SELECT }>): ActionSuggestionView {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    rationale: row.rationale,
    score: row.score,
    status: row.status,
    decisionReason: row.decisionReason,
    createdActionId: row.createdActionId,
    createdAt: row.createdAt.toISOString(),
    sources: row.sources.map((source) => ({
      sourceCode: source.sourceCode,
      sourcePlantName: source.sourcePlantName,
      measureText: source.measureText,
      similarity: source.similarity,
      matchedCause: Boolean(source.matchedCauseCode),
      appliedStatus: source.sourceActionStatus ?? null,
    })),
  };
}

export async function listActionSuggestions(input: { plantId: string; target: SuggestionTarget }) {
  const rows = await prisma.actionSuggestion.findMany({
    where: { plantId: input.plantId, ...targetWhere(input.target), status: { not: ActionSuggestionStatus.EXPIRED } },
    orderBy: [{ createdAt: "desc" }, { score: "desc" }],
    take: 20,
    select: SUGGESTION_SELECT,
  });
  return rows.map(toView);
}

async function collectCandidates(context: CaseContext) {
  let notice: SuggestionNotice = null;
  let appliedUnavailable = false;
  // Both searches embed the same summary: run them concurrently.
  const [semanticResult, appliedResult] = await Promise.allSettled([
    findSimilarKnowledgeDocumentIds({ text: context.summary, excludeSewoId: context.excludeSewoId, limit: RETRIEVAL_LIMIT }),
    findSimilarActionKnowledge({ text: context.summary, excludeActionIds: context.caseActionIds, limit: RETRIEVAL_LIMIT }),
  ]);
  let semanticHits: Array<{ documentId: string; similarity: number }> = [];
  if (semanticResult.status === "fulfilled") {
    semanticHits = semanticResult.value;
  } else {
    // Never log the case text: only the error.
    logger.warn({ err: semanticResult.reason }, "action_suggestion_semantic_search_failed");
    notice = "SEMANTIC_UNAVAILABLE";
  }
  let appliedHits: Array<{ actionId: string; similarity: number }> = [];
  if (appliedResult.status === "fulfilled") {
    appliedHits = appliedResult.value;
  } else {
    logger.warn({ err: appliedResult.reason }, "action_suggestion_applied_measure_search_failed");
    appliedUnavailable = true;
  }
  const causeHits = await findKnowledgeDocumentIdsByCauseCodes({
    causeCodes: context.causeCodes,
    excludeSewoId: context.excludeSewoId,
    limit: RETRIEVAL_LIMIT,
  });
  const similarityById = new Map(semanticHits.map((hit) => [hit.documentId, hit.similarity]));
  const documents = await loadKnowledgeCandidateDocuments([...new Set([...similarityById.keys(), ...causeHits])]);

  const candidates: MeasureCandidate[] = documents.flatMap((document) => {
    const matchedCauseCode = document.confirmedCauseCodes.find((code) => context.causeCodes.includes(code)) ?? null;
    const similarity = similarityById.get(document.documentId) ?? 0;
    const sourcePlantName = document.sourceType === IncidentKnowledgeSourceType.HISTORICAL_PDF ? "" : document.plantName;
    return document.actions.map((action) => ({
      id: action.id,
      recordId: document.recordId,
      measure: action.description,
      actionType: action.actionType,
      sourcePlantId: document.plantId,
      sourcePlantName,
      sourceCode: document.code,
      similarity,
      matchedCauseCode,
      score: scoreCandidate({ similarity, causeMatch: Boolean(matchedCauseCode) }),
    }));
  });

  let appliedCandidates: MeasureCandidate[] = [];
  try {
    const appliedSimilarity = new Map(appliedHits.map((hit) => [hit.actionId, hit.similarity]));
    const appliedMeasures = await loadAppliedMeasures(appliedHits.map((hit) => hit.actionId));
    appliedCandidates = appliedMeasures.map((measure) => {
      const similarity = appliedSimilarity.get(measure.actionId) ?? 0;
      const weight = measure.status === "CLOSED" ? APPLIED_MEASURE_STATUS_WEIGHT.CLOSED : APPLIED_MEASURE_STATUS_WEIGHT.ONGOING;
      return {
        id: `applied-${measure.actionId}`,
        recordId: null,
        measure: measure.measureText,
        actionType: null,
        sourcePlantId: measure.plantId,
        sourcePlantName: measure.plantName,
        sourceCode: measure.actionCode,
        similarity,
        matchedCauseCode: null,
        score: Number((scoreCandidate({ similarity, causeMatch: false }) * weight).toFixed(4)),
        sourceActionId: measure.actionId,
        sourceActionStatus: measure.status,
      };
    });
  } catch (error) {
    logger.warn({ err: error }, "action_suggestion_applied_measure_load_failed");
    appliedUnavailable = true;
  }
  return { ranked: rankMeasureCandidates([...candidates, ...appliedCandidates], MAX_CANDIDATES_FOR_DRAFT), notice, appliedUnavailable };
}

export async function generateActionSuggestions(input: {
  plantId: string;
  actorUserId: string;
  locale: string;
  target: SuggestionTarget;
  trigger?: ActionSuggestionTrigger;
  drafter?: SuggestionDrafter;
}): Promise<GenerateSuggestionsResult> {
  const context = await loadCaseContext(input.plantId, input.target);
  const { ranked, notice, appliedUnavailable } = await collectCandidates(context);
  const where = { plantId: input.plantId, ...targetWhere(input.target), status: ActionSuggestionStatus.PENDING };

  if (!ranked.length) {
    if (notice === "SEMANTIC_UNAVAILABLE" || appliedUnavailable) {
      // Outage, not absence of similar cases: keep what the user already has.
      return { suggestions: await listActionSuggestions({ plantId: input.plantId, target: input.target }), notice: "SEMANTIC_UNAVAILABLE" };
    }
    await prisma.actionSuggestion.updateMany({ where, data: { status: ActionSuggestionStatus.EXPIRED } });
    return { suggestions: [], notice: notice ?? "NO_SIMILAR_CASES" };
  }

  let drafts;
  try {
    drafts = await (input.drafter ?? anthropicSuggestionDrafter)({
      locale: input.locale,
      caseSummary: context.summary,
      candidates: ranked.map((candidate) => ({
        id: candidate.id,
        measure: candidate.measure,
        sourceLabel: candidate.sourceActionStatus
          ? [candidate.sourceActionStatus === "CLOSED" ? "Applied measure (closed)" : "Applied measure (in progress)", candidate.sourcePlantName, candidate.sourceCode].filter(Boolean).join(" · ")
          : [candidate.sourcePlantName || "Historical report", candidate.sourceCode].filter(Boolean).join(" · "),
        matchedCause: Boolean(candidate.matchedCauseCode),
      })),
    });
  } catch (error) {
    if (error instanceof SuggestionDrafterUnavailableError) {
      return { suggestions: await listActionSuggestions({ plantId: input.plantId, target: input.target }), notice: "AI_UNAVAILABLE" };
    }
    throw error;
  }
  if (!drafts.length) {
    // The drafter returns [] on refusal/truncation/invalid output: keep what the user already has.
    return { suggestions: await listActionSuggestions({ plantId: input.plantId, target: input.target }), notice: "AI_UNAVAILABLE" };
  }

  const candidateById = new Map(ranked.map((candidate) => [candidate.id, candidate]));
  const fresh = drafts
    .filter((draft) => !context.existingTitles.has(normalizeMeasureText(draft.title)))
    .map((draft) => ({ draft, sources: draft.sourceCandidateIds.flatMap((id) => candidateById.get(id) ?? []) }))
    .filter((entry) => entry.sources.length > 0);
  if (!fresh.length) {
    return { suggestions: await listActionSuggestions({ plantId: input.plantId, target: input.target }), notice: "NO_NEW_MEASURES" };
  }

  await prisma.$transaction(async (tx) => {
    await tx.actionSuggestion.updateMany({ where, data: { status: ActionSuggestionStatus.EXPIRED } });
    for (const { draft, sources } of fresh) {
      await tx.actionSuggestion.create({
        data: {
          plantId: input.plantId,
          ...targetWhere(input.target),
          trigger: input.trigger ?? ActionSuggestionTrigger.MANUAL,
          title: draft.title,
          description: draft.description,
          category: draft.category,
          rationale: draft.rationale,
          score: Math.max(...sources.map((source) => source.score)),
          generatorVersion: GENERATOR_VERSION,
          modelId: input.drafter ? null : env.ANTHROPIC_MODEL,
          sources: {
            create: sources.map((source) => ({
              incidentKnowledgeRecordId: source.recordId,
              incidentKnowledgeActionId: source.sourceActionId ? null : source.id,
              sourceActionId: source.sourceActionId ?? null,
              sourceActionStatus: source.sourceActionStatus ?? null,
              sourcePlantId: source.sourcePlantId,
              sourcePlantName: source.sourcePlantName,
              sourceCode: source.sourceCode,
              measureText: source.measure,
              similarity: source.similarity,
              matchedCauseCode: source.matchedCauseCode,
            })),
          },
        },
      });
    }
  });

  await writeAuditLog({
    entityType: "ActionSuggestion",
    entityId: "sewoId" in input.target ? input.target.sewoId : input.target.communicationId,
    action: "ACTION_SUGGESTIONS_GENERATED",
    actorUserId: input.actorUserId,
    plantId: input.plantId,
    diff: { after: { count: fresh.length, generatorVersion: GENERATOR_VERSION, trigger: input.trigger ?? "MANUAL" }, fieldsChanged: [] },
  });

  return { suggestions: await listActionSuggestions({ plantId: input.plantId, target: input.target }), notice };
}

export type SuggestionDecision =
  | { decision: "REJECT"; reason: string }
  | {
      decision: "ACCEPT";
      title?: string;
      description?: string;
      category?: ActionCategory;
      priority: ActionPriority;
      ownerUserId: string;
      dueDate: Date;
    };

export async function decideActionSuggestion(input: {
  plantId: string;
  actorUserId: string;
  suggestionId: string;
  decision: SuggestionDecision;
}) {
  const suggestion = await prisma.actionSuggestion.findFirst({
    where: { id: input.suggestionId, plantId: input.plantId },
    select: { id: true, sewoId: true, communicationId: true, title: true, description: true, category: true, status: true },
  });
  if (!suggestion) throw new ActionSuggestionError("NOT_FOUND", "Suggestion not found for this plant");
  if (suggestion.status !== ActionSuggestionStatus.PENDING) throw new ActionSuggestionError("NOT_PENDING", "This suggestion was already decided");

  const decidedAt = new Date();
  const claimWhere = { id: suggestion.id, plantId: input.plantId, status: ActionSuggestionStatus.PENDING };

  if (input.decision.decision === "REJECT") {
    const claimed = await prisma.actionSuggestion.updateMany({
      where: claimWhere,
      data: { status: ActionSuggestionStatus.REJECTED, decisionReason: input.decision.reason, decidedByUserId: input.actorUserId, decidedAt },
    });
    if (!claimed.count) throw new ActionSuggestionError("NOT_PENDING", "This suggestion was already decided");
    await writeAuditLog({
      entityType: "ActionSuggestion", entityId: suggestion.id, action: "ACTION_SUGGESTION_REJECTED",
      actorUserId: input.actorUserId, plantId: input.plantId,
      diff: { after: { reason: input.decision.reason }, fieldsChanged: ["status"] },
    });
    return { status: ActionSuggestionStatus.REJECTED, createdActionId: null };
  }

  const accept = input.decision;
  const owner = await prisma.userPlantRole.findFirst({
    where: { plantId: input.plantId, userId: accept.ownerUserId, user: { isActive: true } },
    select: { userId: true },
  });
  if (!owner) throw new ActionSuggestionError("INVALID_OWNER", "Select an active action owner for this plant");
  if (suggestion.communicationId) {
    const linkable = await prisma.communication.findFirst({
      where: { id: suggestion.communicationId, plantId: input.plantId, status: { in: [...LINKABLE_COMMUNICATION_STATUSES] } },
      select: { id: true },
    });
    if (!linkable) throw new ActionSuggestionError("TARGET_NOT_LINKABLE", "The communication is not validated");
  }

  const title = accept.title?.trim() || suggestion.title;
  const description = accept.description?.trim() || suggestion.description;
  const edited = title !== suggestion.title || description !== suggestion.description;
  const status = edited ? ActionSuggestionStatus.EDITED : ActionSuggestionStatus.ACCEPTED;

  const claimed = await prisma.actionSuggestion.updateMany({
    where: claimWhere,
    data: { status, decidedByUserId: input.actorUserId, decidedAt },
  });
  if (!claimed.count) throw new ActionSuggestionError("NOT_PENDING", "This suggestion was already decided");

  const releaseClaim = async () => {
    try {
      await prisma.actionSuggestion.updateMany({
        where: { id: suggestion.id, status, createdActionId: null },
        data: { status: ActionSuggestionStatus.PENDING, decidedByUserId: null, decidedAt: null },
      });
    } catch {
      // A failed release must never mask the original error.
    }
  };

  let action;
  try {
    const payload = createActionInput.parse({
      sourceType: suggestion.sewoId ? "SEWO" : "COMMUNICATION",
      ...(suggestion.sewoId ? { sewoId: suggestion.sewoId } : { communicationId: suggestion.communicationId }),
      category: accept.category ?? suggestion.category,
      priority: accept.priority,
      title,
      description,
      ownerUserId: accept.ownerUserId,
      dueDate: accept.dueDate,
    });
    action = await ActionService.create({ plantId: input.plantId, actorUserId: input.actorUserId, payload });
  } catch (error) {
    await releaseClaim();
    if (error instanceof ActionValidationError) throw new ActionSuggestionError("TARGET_NOT_LINKABLE", error.message);
    if (error instanceof ZodError) {
      throw new ActionSuggestionError("INVALID_ACTION", error.issues[0]?.message ?? "The action data is not valid");
    }
    throw error;
  }

  if (action.idempotency.reusedExistingAction) {
    await releaseClaim();
    throw new ActionSuggestionError("ACTION_EXISTS", `This communication already has an open action (${action.id})`);
  }

  await prisma.actionSuggestion.update({ where: { id: suggestion.id }, data: { createdActionId: action.id } });
  await writeAuditLog({
    entityType: "ActionSuggestion", entityId: suggestion.id, action: "ACTION_SUGGESTION_ACCEPTED",
    actorUserId: input.actorUserId, plantId: input.plantId,
    diff: { after: { createdActionId: action.id, edited }, fieldsChanged: ["status", "createdActionId"] },
  });
  return { status, createdActionId: action.id };
}
