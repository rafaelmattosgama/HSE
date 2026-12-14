import Link from "next/link";
import { RoleCode } from "@prisma/client";
import { redirect } from "next/navigation";
import { CreateSmatAudit } from "@/components/feature/create-smat-audit";
import { getRequestSession } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { getPlantByCodeOrThrow } from "@/lib/plant-by-code";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { getSmatUi, type SmatUi } from "@/lib/smat-ui";
import { translateForViewer } from "@/lib/services/viewer-translation-service";
import { plantPageMetadata } from "@/lib/page-metadata";

export const generateMetadata = plantPageMetadata("smat");

const ALLOWED_ROLES: RoleCode[] = [
  RoleCode.N0_ADMIN,
  RoleCode.N1_CORPORATE,
  RoleCode.N2_PLANT_MANAGER,
  RoleCode.N3_SAFETY,
  RoleCode.N4_SUPERVISOR,
];

type StoredObservation = {
  category: string;
  description: string;
};

function renderObservationList(input: unknown, ui: SmatUi) {
  const rows = Array.isArray(input) ? (input as StoredObservation[]) : [];
  const visible = rows.filter((entry) => entry?.description?.trim().length > 0);

  if (visible.length === 0) {
    return <p className="text-sm text-slate-500">{ui.noRecords}</p>;
  }

  return (
    <div className="space-y-2">
      {visible.map((entry, index) => (
        <div key={`${entry.category}-${index}`} className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-700">
          <p className="font-medium text-slate-900">{ui.categories[entry.category as keyof SmatUi["categories"]] ?? entry.category}</p>
          <p className="mt-1">{entry.description}</p>
        </div>
      ))}
    </div>
  );
}

export default async function SmatPage({ params }: { params: Promise<{ plant: string }> }) {
  const { plant } = await params;
  const session = await getRequestSession();

  if (!session?.user) {
    redirect("/login");
  }

  const allowed = session.user.plantRoles.some(
    (entry) =>
      (entry.plantCode === plant || entry.role === RoleCode.N0_ADMIN || entry.role === RoleCode.N1_CORPORATE) &&
      ALLOWED_ROLES.includes(entry.role),
  );

  if (!allowed) {
    redirect(`/app/${plant}/dashboards`);
  }

  const plantRow = await getPlantByCodeOrThrow(plant);
  const uiLocale = await getServerUiLocale({
    userLanguage: session.user.language,
    plantLanguage: plantRow.defaultLanguage,
  });
  const smatUi = getSmatUi(uiLocale);
  const [audits, owners] = await prisma.$transaction([
    prisma.smatAudit.findMany({
      where: { plantId: plantRow.id },
      include: {
        auditorUser: {
          select: { name: true },
        },
        communication: {
          select: {
            id: true,
            type: true,
            status: true,
            reporterName: true,
          },
        },
        attachments: true,
        actionLinks: {
          include: {
            action: {
              include: {
                ownerUser: {
                  select: { name: true },
                },
              },
            },
          },
        },
      },
      orderBy: [{ auditDate: "desc" }, { createdAt: "desc" }],
      take: 50,
    }),
    prisma.userPlantRole.findMany({
      where: {
        plantId: plantRow.id,
        user: { isActive: true },
      },
      include: { user: true },
      orderBy: {
        user: {
          name: "asc",
        },
      },
    }),
  ]);
  const translatedBlocks = await translateForViewer(
    uiLocale,
    audits.flatMap((audit) => {
      const observationDescriptions = [
        ...(Array.isArray(audit.safeActs) ? (audit.safeActs as StoredObservation[]).map((item) => item.description) : []),
        ...(Array.isArray(audit.safeConditions) ? (audit.safeConditions as StoredObservation[]).map((item) => item.description) : []),
        ...(Array.isArray(audit.unsafeActs) ? (audit.unsafeActs as StoredObservation[]).map((item) => item.description) : []),
        ...(Array.isArray(audit.unsafeConditions) ? (audit.unsafeConditions as StoredObservation[]).map((item) => item.description) : []),
      ];
      return [
        audit.areaExamined,
        audit.locationExamined,
        audit.notes,
        audit.answer1,
        audit.answer2,
        audit.answer3,
        audit.answer4,
        audit.answer5,
        audit.answer6,
        ...audit.actionLinks.map((entry) => entry.action.title),
        ...observationDescriptions,
      ];
    }),
  );

  let translationIndex = 0;
  const translatedAudits = audits.map((audit) => {
    const translateObservationList = (input: unknown) =>
      Array.isArray(input)
        ? (input as StoredObservation[]).map((entry) => ({
            ...entry,
            description: translatedBlocks[translationIndex++] ?? entry.description,
          }))
        : [];

    const translatedAudit = {
      ...audit,
      areaExamined: translatedBlocks[translationIndex++] ?? audit.areaExamined,
      locationExamined: translatedBlocks[translationIndex++] ?? audit.locationExamined,
      notes: translatedBlocks[translationIndex++] ?? audit.notes,
      answer1: translatedBlocks[translationIndex++] ?? audit.answer1,
      answer2: translatedBlocks[translationIndex++] ?? audit.answer2,
      answer3: translatedBlocks[translationIndex++] ?? audit.answer3,
      answer4: translatedBlocks[translationIndex++] ?? audit.answer4,
      answer5: translatedBlocks[translationIndex++] ?? audit.answer5,
      answer6: translatedBlocks[translationIndex++] ?? audit.answer6,
      actionLinks: audit.actionLinks.map((entry) => ({
        ...entry,
        action: {
          ...entry.action,
          title: translatedBlocks[translationIndex++] ?? entry.action.title,
        },
      })),
      safeActs: translateObservationList(audit.safeActs),
      safeConditions: translateObservationList(audit.safeConditions),
      unsafeActs: translateObservationList(audit.unsafeActs),
      unsafeConditions: translateObservationList(audit.unsafeConditions),
    };

    return translatedAudit;
  });

  return (
    <>
      <header className="rounded-2xl bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">SMAT</h1>
      </header>

      <CreateSmatAudit
        plantCode={plant}
        auditorName={session.user.name ?? ""}
        locale={uiLocale}
        owners={owners.map((entry) => ({
          id: entry.user.id,
          name: entry.user.name,
        }))}
      />

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">{smatUi.recentAudits}</h2>
          <p className="text-sm text-slate-500">{smatUi.recordCount(audits.length)}</p>
        </div>

        {audits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            {smatUi.noAudits}
          </div>
        ) : (
          <div className="space-y-4">
            {translatedAudits.map((audit) => (
              <article key={audit.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900">{audit.auditorName}</h3>
                    <p className="mt-1 text-sm text-slate-600">
                      {audit.auditDate.toISOString().slice(0, 10)}
                      {audit.startTimeText ? ` | ${audit.startTimeText}` : ""}
                      {audit.endTimeText ? ` - ${audit.endTimeText}` : ""}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {smatUi.area}: {audit.areaExamined || "-"} | {smatUi.location}: {audit.locationExamined || "-"}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {smatUi.communication}: {audit.communication ? `${audit.communication.type} | ${audit.communication.reporterName} | ${audit.communication.status}` : smatUi.notLinked}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                      <p>{smatUi.observed}: {audit.peopleObservedCount}</p>
                      <p>{smatUi.involved}: {audit.peopleInvolvedCount}</p>
                      <p>{smatUi.safeUnsafePeople}: {audit.peopleSafeCount} / {audit.peopleUnsafeCount}</p>
                    </div>
                    <div className="flex gap-2">
                      <Link href={`/api/plants/${plant}/smat/${audit.id}/export?format=pdf`} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                        {smatUi.exportPdf}
                      </Link>
                      <Link href={`/api/plants/${plant}/smat/${audit.id}/export?format=xlsx`} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                        {smatUi.exportExcel}
                      </Link>
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <section>
                    <h4 className="mb-2 text-sm font-semibold text-slate-900">{smatUi.sectionCodes.safeActs}</h4>
                    {renderObservationList(audit.safeActs, smatUi)}
                  </section>
                  <section>
                    <h4 className="mb-2 text-sm font-semibold text-slate-900">{smatUi.sectionCodes.safeConditions}</h4>
                    {renderObservationList(audit.safeConditions, smatUi)}
                  </section>
                  <section>
                    <h4 className="mb-2 text-sm font-semibold text-slate-900">{smatUi.sectionCodes.unsafeActs}</h4>
                    {renderObservationList(audit.unsafeActs, smatUi)}
                  </section>
                  <section>
                    <h4 className="mb-2 text-sm font-semibold text-slate-900">{smatUi.sectionCodes.unsafeConditions}</h4>
                    {renderObservationList(audit.unsafeConditions, smatUi)}
                  </section>
                </div>

                <div className="mt-4 grid gap-4 lg:grid-cols-3">
                  <section className="rounded-xl border border-slate-200 p-4">
                    <h4 className="text-sm font-semibold text-slate-900">{smatUi.questionGuide}</h4>
                    <div className="mt-3 space-y-3 text-sm text-slate-700">
                      {[audit.answer1, audit.answer2, audit.answer3, audit.answer4, audit.answer5, audit.answer6].map((answer, index) => (
                        <div key={index}>
                          <p className="font-medium text-slate-900">{index + 1}.</p>
                          <p>{answer?.trim() ? answer : "-"}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 p-4">
                    <h4 className="text-sm font-semibold text-slate-900">{smatUi.notesAndContext}</h4>
                    <div className="mt-3 space-y-2 text-sm text-slate-700">
                      <p>{smatUi.safeUnsafeConditions}: {audit.workConditionsSafeCount} / {audit.workConditionsUnsafeCount}</p>
                      <p>{smatUi.positiveNegativeReactions}: {audit.reactionsPositiveCount} / {audit.reactionsNegativeCount}</p>
                      <p>{smatUi.recordedBy}: {audit.auditorUser?.name ?? "-"}</p>
                      <p className="rounded-md bg-slate-50 p-3">{audit.notes?.trim() ? audit.notes : smatUi.noNotes}</p>
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 p-4">
                    <h4 className="text-sm font-semibold text-slate-900">{smatUi.photosAndActions}</h4>
                    <div className="mt-3 space-y-3 text-sm text-slate-700">
                      <div>
                        <p className="font-medium text-slate-900">{smatUi.attachments}</p>
                        {audit.attachments.length === 0 ? (
                          <p>{smatUi.noAttachments}</p>
                        ) : (
                          <div className="mt-2 space-y-2">
                            {audit.attachments.map((attachment) => (
                              <div key={attachment.id} className="rounded-md bg-slate-50 p-2">
                                <p>{attachment.fileName}</p>
                                {attachment.caption ? <p className="mt-1 text-xs text-slate-500">{attachment.caption}</p> : null}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <p className="font-medium text-slate-900">{smatUi.createdActions}</p>
                        {audit.actionLinks.length === 0 ? (
                          <p>{smatUi.noLinkedActions}</p>
                        ) : (
                          <div className="mt-2 space-y-2">
                            {audit.actionLinks.map((entry) => (
                              <Link key={entry.id} href={`/app/${plant}/actions/${entry.action.id}`} className="block rounded-md bg-slate-50 p-2 hover:bg-slate-100">
                                <span className="font-medium text-slate-900">{entry.action.title}</span>
                                <span className="block text-xs text-slate-500">{entry.action.status} | {entry.action.ownerUser.name}</span>
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </section>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
