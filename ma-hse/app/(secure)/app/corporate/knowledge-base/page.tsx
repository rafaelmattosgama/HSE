import { redirect } from "next/navigation";
import { IncidentKnowledgeReviewStatus, RoleCode } from "@prisma/client";
import { getRequestSession } from "@/lib/auth/session";
import { IncidentKnowledgeWorkspace } from "@/components/feature/incident-knowledge-workspace";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-link";
import { canReadIncidentKnowledge, canViewIncidentKnowledgeOriginal } from "@/lib/incident-knowledge-access";
import { prisma } from "@/lib/prisma";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { pageMetadata } from "@/lib/page-metadata";

export const generateMetadata = pageMetadata((ui) => ui.modules.knowledgeBase);

export default async function CorporateIncidentKnowledgePage({
  searchParams,
}: {
  searchParams: Promise<{ documentId?: string }>;
}) {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");
  // N1/N3 consult the approved knowledge of the whole group read-only; the APIs enforce the same rules.
  if (!canReadIncidentKnowledge(session.user.plantRoles)) redirect("/app/corporate");
  const canManage = session.user.plantRoles.some((entry) => entry.role === RoleCode.N0_ADMIN);
  const canViewOriginal = canViewIncidentKnowledgeOriginal(session.user.plantRoles);

  const [{ documentId }, plants, storagePlant, initialDocument] = await Promise.all([
    searchParams,
    prisma.plant.findMany({ orderBy: { code: "asc" }, select: { code: true, name: true } }),
    prisma.plant.findFirst({ where: { isActive: true }, orderBy: { code: "asc" }, select: { code: true } }),
    searchParams.then(({ documentId: id }) => id
      ? prisma.incidentKnowledgeDocument.findFirst({
          where: { id, ...(canManage ? {} : { archivedAt: null, reviewStatus: IncidentKnowledgeReviewStatus.APPROVED }) },
          select: { plant: { select: { code: true } } },
        })
      : null),
  ]);
  const locale = await getServerUiLocale({ userLanguage: session.user.language });

  return (
    <main id={MAIN_CONTENT_ID}>
      <IncidentKnowledgeWorkspace
        plants={plants}
        storagePlantCode={storagePlant?.code ?? ""}
        locale={locale}
        canManage={canManage}
        canViewOriginal={canViewOriginal}
        initialDocumentId={documentId ?? null}
        initialDocumentPlantCode={initialDocument?.plant.code ?? ""}
      />
    </main>
  );
}
