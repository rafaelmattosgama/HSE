import { z } from "zod";
import { IncidentKnowledgeActionStatus, IncidentKnowledgeCauseAssessment, IncidentKnowledgeExtractionStatus, IncidentKnowledgeReviewStatus, IncidentKnowledgeSourceType } from "@prisma/client";
import { fail, ok } from "@/lib/api";
import {
  canManageIncidentKnowledge,
  canViewIncidentKnowledgeOriginal,
  canViewUnapprovedIncidentKnowledge,
  INCIDENT_KNOWLEDGE_VIEW_ROLES,
} from "@/lib/incident-knowledge-access";
import { findPlantByCode, getPlantByCode } from "@/lib/plant";
import { prisma } from "@/lib/prisma";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { requireIncidentKnowledgeReadAccess } from "@/lib/rbac/incident-knowledge";
import { sanitizeIncidentKnowledgeText } from "@/lib/services/incident-knowledge-privacy";
import { translateIncidentKnowledgeForViewer } from "@/lib/services/incident-knowledge-viewer-translation";
import { normalizeUiLocale } from "@/lib/ui-locale";

const nullableText = z.string().trim().max(12_000).nullable();
function isValidDateOnly(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const nullableDate = z.string().refine(isValidDateOnly, "Enter a real calendar date.").nullable();

const reviewInput = z.object({
  incidentType: nullableText,
  record: z.object({
    incidentCode: nullableText,
    incidentDate: nullableDate,
    department: nullableText,
    workstation: nullableText,
    equipment: nullableText,
    shift: nullableText,
    operationType: nullableText,
    occurrenceDescription: nullableText,
    occurrenceMechanism: nullableText,
    injuryType: nullableText,
    bodyPart: nullableText,
    consequence: nullableText,
    immediateCorrectiveAction: nullableText,
    lessonsLearned: nullableText,
    previousRelatedOccurrences: nullableText,
    sifPsifClassification: nullableText,
  }).strict(),
  causes: z.array(z.object({
    originalCauseCode: nullableText,
    originalCauseLabel: nullableText,
    originalTaxonomyVersion: nullableText,
    normalizedCauseCode: nullableText,
    normalizedCategory: nullableText,
    description: nullableText,
    assessmentStatus: z.nativeEnum(IncidentKnowledgeCauseAssessment),
    sourcePage: z.number().int().positive().nullable(),
    sourceSection: nullableText,
  }).strict()).max(50),
  actions: z.array(z.object({
    description: z.string().trim().min(1).max(12_000),
    actionType: nullableText,
    responsible: nullableText,
    plannedClosureDate: nullableDate,
    actualClosureDate: nullableDate,
    status: z.nativeEnum(IncidentKnowledgeActionStatus),
    sourcePage: z.number().int().positive().nullable(),
    sourceSection: nullableText,
  }).strict()).max(100),
}).strict();

function parseDate(value: string | null) {
  return value ? new Date(`${value}T00:00:00.000Z`) : null;
}

// The documents PATCH accepts edits for. Only these keep the stored text on screen,
// so a reviewer never saves a translation over the original.
function isOpenForReview(document: { reviewStatus: IncidentKnowledgeReviewStatus; extractionStatus: IncidentKnowledgeExtractionStatus }) {
  return document.reviewStatus !== IncidentKnowledgeReviewStatus.APPROVED
    && document.reviewStatus !== IncidentKnowledgeReviewStatus.REJECTED
    && document.extractionStatus !== IncidentKnowledgeExtractionStatus.UPLOADED
    && document.extractionStatus !== IncidentKnowledgeExtractionStatus.EXTRACTING
    && document.extractionStatus !== IncidentKnowledgeExtractionStatus.INDEXING;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ plantCode: string; documentId: string }> },
) {
  const { plantCode, documentId } = await context.params;
  const auth = await requireIncidentKnowledgeReadAccess();
  if ("error" in auth) return auth.error;
  const canSeeAll = canViewUnapprovedIncidentKnowledge(auth.session.user.plantRoles, plantCode);
  const plant = await findPlantByCode(plantCode);
  if (!plant) return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  const document = await prisma.incidentKnowledgeDocument.findFirst({
    where: {
      id: documentId,
      plantId: plant.id,
      archivedAt: null,
      ...(canSeeAll ? {} : { reviewStatus: IncidentKnowledgeReviewStatus.APPROVED }),
    },
    select: {
      id: true,
      sourceType: true,
      sourceReference: true,
      originalFilename: true,
      incidentDate: true,
      incidentType: true,
      extractionStatus: true,
      reviewStatus: true,
      documentVersion: true,
      lastError: true,
      reviewComment: true,
      createdAt: true,
      reviewedAt: true,
      record: {
        include: {
          causes: { orderBy: { createdAt: "asc" } },
          actions: { orderBy: { createdAt: "asc" } },
          evidences: { orderBy: [{ sourcePage: "asc" }, { fieldName: "asc" }] },
        },
      },
    },
  });
  if (!document) return fail("NOT_FOUND", "Knowledge Base document not found.", 404);

  const canManage = canManageIncidentKnowledge(auth.session.user.plantRoles, plantCode);
  const locale = normalizeUiLocale(auth.session.user.language);
  if (canManage) {
    const translation = isOpenForReview(document) ? null : await translateIncidentKnowledgeForViewer(locale, document);
    return ok({ document, canManage, translation });
  }

  // Readers get the same privacy filtering as the agent tools: every free-text
  // field is sanitized, extraction errors, review notes and extraction evidence
  // stay with N0, and the action owner (a person's name) is never exposed.
  const sanitizeRecordText = (value: string | null) => sanitizeIncidentKnowledgeText(value);
  // Uploaded file names (also the reference of historical PDFs) can contain
  // personal names, so readers without the original PDF do not get them.
  const canViewOriginal = canViewIncidentKnowledgeOriginal(auth.session.user.plantRoles);
  const hidesFileName = !canViewOriginal && document.sourceType === IncidentKnowledgeSourceType.HISTORICAL_PDF;
  const safeDocument = {
    ...document,
    sourceReference: hidesFileName ? null : sanitizeIncidentKnowledgeText(document.sourceReference),
    originalFilename: canViewOriginal ? sanitizeIncidentKnowledgeText(document.originalFilename) : null,
    incidentType: sanitizeIncidentKnowledgeText(document.incidentType),
    lastError: null,
    reviewComment: null,
    record: document.record ? {
      ...document.record,
      incidentCode: sanitizeRecordText(document.record.incidentCode),
      department: sanitizeRecordText(document.record.department),
      workstation: sanitizeRecordText(document.record.workstation),
      equipment: sanitizeRecordText(document.record.equipment),
      shift: sanitizeRecordText(document.record.shift),
      operationType: sanitizeRecordText(document.record.operationType),
      occurrenceDescription: sanitizeRecordText(document.record.occurrenceDescription),
      occurrenceMechanism: sanitizeRecordText(document.record.occurrenceMechanism),
      injuryType: sanitizeRecordText(document.record.injuryType),
      bodyPart: sanitizeRecordText(document.record.bodyPart),
      consequence: sanitizeRecordText(document.record.consequence),
      immediateCorrectiveAction: sanitizeRecordText(document.record.immediateCorrectiveAction),
      lessonsLearned: sanitizeRecordText(document.record.lessonsLearned),
      previousRelatedOccurrences: sanitizeRecordText(document.record.previousRelatedOccurrences),
      sifPsifClassification: sanitizeRecordText(document.record.sifPsifClassification),
      causes: document.record.causes.map((cause) => ({
        ...cause,
        originalCauseCode: sanitizeRecordText(cause.originalCauseCode),
        originalCauseLabel: sanitizeRecordText(cause.originalCauseLabel),
        normalizedCauseCode: sanitizeRecordText(cause.normalizedCauseCode),
        normalizedCategory: sanitizeRecordText(cause.normalizedCategory),
        description: sanitizeRecordText(cause.description),
        sourceSection: sanitizeRecordText(cause.sourceSection),
      })),
      actions: document.record.actions.map((action) => ({
        ...action,
        description: sanitizeIncidentKnowledgeText(action.description) ?? "",
        actionType: sanitizeRecordText(action.actionType),
        responsible: null,
        sourceSection: sanitizeRecordText(action.sourceSection),
      })),
      evidences: [],
    } : null,
  };

  // Translated after sanitizing, so personal data never reaches the translation provider.
  return ok({ document: safeDocument, canManage, translation: await translateIncidentKnowledgeForViewer(locale, safeDocument) });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ plantCode: string; documentId: string }> },
) {
  const { plantCode, documentId } = await context.params;
  const auth = await requirePlantAccess(plantCode, INCIDENT_KNOWLEDGE_VIEW_ROLES);
  if ("error" in auth) return auth.error;
  if (!canManageIncidentKnowledge(auth.session.user.plantRoles, plantCode)) {
    return fail("FORBIDDEN", "Only an HSE reviewer can change extracted fields.", 403);
  }
  const body = await request.json().catch(() => null);
  const parsed = reviewInput.safeParse(body);
  if (!parsed.success) return fail("INVALID_REVIEW", "The review fields are invalid.", 400);

  const plant = await getPlantByCode(plantCode);
  const document = await prisma.incidentKnowledgeDocument.findFirst({
    where: { id: documentId, plantId: plant.id, archivedAt: null },
    select: { id: true, reviewStatus: true, extractionStatus: true, incidentDate: true, incidentType: true },
  });
  if (!document) return fail("NOT_FOUND", "Knowledge Base document not found.", 404);
  if (document.reviewStatus === IncidentKnowledgeReviewStatus.APPROVED) {
    return fail("REPROCESS_REQUIRED", "Approved documents must be reprocessed into a new review before edits.", 409);
  }
  if (document.reviewStatus === IncidentKnowledgeReviewStatus.REJECTED) {
    return fail("REPROCESS_REQUIRED", "Rejected documents must be reprocessed before editing.", 409);
  }
  if (document.extractionStatus === IncidentKnowledgeExtractionStatus.UPLOADED
    || document.extractionStatus === IncidentKnowledgeExtractionStatus.EXTRACTING
    || document.extractionStatus === IncidentKnowledgeExtractionStatus.INDEXING) {
    return fail("EXTRACTION_IN_PROGRESS", "Wait for extraction to finish before editing this document.", 409);
  }

  const input = parsed.data;
  const date = parseDate(input.record.incidentDate);
  const changedFields = Object.keys(input.record);

  await prisma.$transaction(async (tx) => {
    const existing = await tx.incidentKnowledgeRecord.findUnique({
      where: { documentId },
      select: { id: true, incidentCode: true, incidentDate: true, department: true, equipment: true, sifPsifClassification: true },
    });
    const previousState = existing ? {
      incidentCode: existing.incidentCode,
      incidentDate: existing.incidentDate?.toISOString().slice(0, 10) ?? null,
      department: existing.department,
      equipment: existing.equipment,
      sifPsifClassification: existing.sifPsifClassification,
      reviewStatus: document.reviewStatus,
    } : { recordPresent: false, reviewStatus: document.reviewStatus };

    const recordFields = {
      ...input.record,
      incidentDate: date,
      extractionConfidence: existing ? undefined : null,
      reviewedAt: null,
    };

    if (existing) {
      await tx.incidentKnowledgeCause.deleteMany({ where: { incidentRecordId: existing.id } });
      await tx.incidentKnowledgeAction.deleteMany({ where: { incidentRecordId: existing.id } });
      await tx.incidentKnowledgeRecord.update({ where: { id: existing.id }, data: recordFields });
    } else {
      await tx.incidentKnowledgeRecord.create({ data: { ...recordFields, plantId: plant.id, documentId } });
    }

    const savedRecord = await tx.incidentKnowledgeRecord.findUniqueOrThrow({
      where: { documentId },
      select: { id: true },
    });
    if (input.causes.length) {
      await tx.incidentKnowledgeCause.createMany({
        data: input.causes.map((cause) => ({ ...cause, incidentRecordId: savedRecord.id })),
      });
    }
    if (input.actions.length) {
      await tx.incidentKnowledgeAction.createMany({
        data: input.actions.map((action) => ({
          ...action,
          plannedClosureDate: parseDate(action.plannedClosureDate),
          actualClosureDate: parseDate(action.actualClosureDate),
          incidentRecordId: savedRecord.id,
        })),
      });
    }

    await tx.incidentKnowledgeDocument.update({
      where: { id: documentId },
      data: {
        incidentDate: date,
        incidentType: input.incidentType,
        extractionStatus: IncidentKnowledgeExtractionStatus.PENDING_REVIEW,
        reviewStatus: IncidentKnowledgeReviewStatus.PENDING,
        lastError: null,
        reviewedById: null,
        reviewedAt: null,
        reviewComment: null,
      },
    });
    await tx.incidentKnowledgeAudit.create({
      data: {
        plantId: plant.id,
        documentId,
        actorUserId: auth.session.user.id,
        operation: "REVIEW_FIELDS_SAVED",
        changes: { changedFields, causeCount: input.causes.length, actionCount: input.actions.length },
        stateBefore: previousState,
        stateAfter: {
          incidentCode: input.record.incidentCode,
          incidentDate: input.record.incidentDate,
          department: input.record.department,
          equipment: input.record.equipment,
          sifPsifClassification: input.record.sifPsifClassification,
          reviewStatus: IncidentKnowledgeReviewStatus.PENDING,
        },
      },
    });
  });

  return ok({ saved: true });
}
