import { NextResponse } from "next/server";
import { IncidentKnowledgeReviewStatus } from "@prisma/client";
import { fail } from "@/lib/api";
import { canViewIncidentKnowledgeOriginal, canViewUnapprovedIncidentKnowledge } from "@/lib/incident-knowledge-access";
import { findPlantByCode } from "@/lib/plant";
import { prisma } from "@/lib/prisma";
import { requireIncidentKnowledgeReadAccess } from "@/lib/rbac/incident-knowledge";
import { StorageService } from "@/lib/services/storage-service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ plantCode: string; documentId: string }> },
) {
  const { plantCode, documentId } = await context.params;
  const auth = await requireIncidentKnowledgeReadAccess();
  if ("error" in auth) return auth.error;
  if (!canViewIncidentKnowledgeOriginal(auth.session.user.plantRoles)) {
    return fail("FORBIDDEN", "Only HSE reviewers can access original incident PDFs.", 403);
  }

  const plant = await findPlantByCode(plantCode);
  if (!plant) return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  const canSeeAll = canViewUnapprovedIncidentKnowledge(auth.session.user.plantRoles, plantCode);
  const document = await prisma.incidentKnowledgeDocument.findFirst({
    where: {
      id: documentId,
      plantId: plant.id,
      archivedAt: null,
      reviewStatus: canSeeAll
        ? { in: [IncidentKnowledgeReviewStatus.PENDING, IncidentKnowledgeReviewStatus.APPROVED, IncidentKnowledgeReviewStatus.REJECTED] }
        : IncidentKnowledgeReviewStatus.APPROVED,
    },
    select: { originalFileKey: true, originalFilename: true, reviewStatus: true },
  });
  if (!document?.originalFileKey) return fail("NOT_FOUND", "PDF not found.", 404);

  await prisma.incidentKnowledgeAudit.create({
    data: {
      plantId: plant.id,
      documentId,
      actorUserId: auth.session.user.id,
      operation: "ORIGINAL_PDF_OPENED",
      changes: { accessType: "ORIGINAL_PDF" },
    },
  });

  const buffer = await StorageService.getObjectBuffer({ key: document.originalFileKey });
  const fileName = (document.originalFilename ?? "incident.pdf").replace(/[\r\n"\\/]/g, "_");

  return new NextResponse(buffer, {
    headers: {
      "cache-control": "private, no-store",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "content-type": "application/pdf",
      "x-content-type-options": "nosniff",
    },
  });
}
