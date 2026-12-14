import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerAuthSession } from "@/lib/auth/session";
import { getCorporateReportAccess } from "@/lib/rbac/corporate-reports";
import { prisma } from "@/lib/prisma";
import { generateCorporateReportAction } from "@/app/(secure)/app/corporate/reports/actions";
import { CorporateReportGeneratorForm } from "@/components/feature/corporate-report-generator-form";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-link";
import { getCorporateReportsUi } from "@/lib/corporate-reports-ui";
import { getMissingCodeLabel } from "@/lib/record-code-ui";
import { pageMetadata } from "@/lib/page-metadata";
import { getServerUiLocale } from "@/lib/server-ui-language";

export const generateMetadata = pageMetadata((_ui, locale) => getCorporateReportsUi(locale).title);

type ReportFileKeys = {
  scope?: string;
  scopeLabel?: string;
  plantCode?: string | null;
  plantName?: string | null;
  pdfKey?: string;
  pdfFileName?: string;
};

function getFileKeys(value: unknown): ReportFileKeys {
  if (!value || typeof value !== "object") {
    return {};
  }

  return value as ReportFileKeys;
}

export default async function CorporateReportsPage({
  searchParams,
}: {
  searchParams?: Promise<{ generated?: string; error?: string }>;
}) {
  const session = await getServerAuthSession();
  if (!session?.user) redirect("/login");
  const access = getCorporateReportAccess(session.user.plantRoles);
  if (!access.canRead) redirect("/app/corporate");
  const uiLocale = await getServerUiLocale({ userLanguage: session.user.language });
  const ui = getCorporateReportsUi(uiLocale);

  const params = (await searchParams) ?? {};
  const [plants, reportRuns] = await Promise.all([
    prisma.plant.findMany({
      where: {
        isActive: true,
        ...(access.global ? {} : { id: { in: access.plantIds } }),
      },
      select: {
        id: true,
        code: true,
        name: true,
      },
      orderBy: {
        name: "asc",
      },
    }),
    prisma.reportRun.findMany({
      where: access.global ? {} : { plantId: { in: access.plantIds } },
      include: {
        plant: {
          select: {
            code: true,
            name: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 100,
    }),
  ]);

  const reports = reportRuns.map((run) => {
    const fileKeys = getFileKeys(run.fileKeys);
    const plantCode = run.plant?.code ?? fileKeys.plantCode ?? null;
    const plantName = run.plant?.name ?? fileKeys.plantName ?? null;
    const isFactoryReport = Boolean(run.plantId);
    const factoryLabel = isFactoryReport
      ? `${plantCode ? `${plantCode.toUpperCase()} - ` : ""}${plantName ?? ui.selectedFactory}`
      : ui.allFactories;

    return {
      id: run.id,
      code: run.codigoCompleto ?? run.codigoAbreviado ?? getMissingCodeLabel(uiLocale),
      type: ui.form.typeLabels[run.type as keyof typeof ui.form.typeLabels] ?? run.type,
      scopeLabel: isFactoryReport ? ui.form.scopeFactory : ui.form.scopeGlobal,
      factoryLabel,
      status: run.status,
      periodStart: run.periodStart.toISOString().slice(0, 10),
      periodEnd: run.periodEnd.toISOString().slice(0, 10),
      createdAt: run.createdAt.toISOString(),
      completedAt: run.completedAt?.toISOString() ?? "-",
      recipientsCount: Array.isArray(run.recipients) ? run.recipients.length : 0,
      pdfFileName: fileKeys.pdfFileName ?? "report.pdf",
      pdfUrl: fileKeys.pdfKey ? `/api/corporate/reports/${run.id}/pdf` : null,
    };
  });

  return (
    <main id={MAIN_CONTENT_ID} className="mx-auto w-full max-w-none px-6 py-6">
      <div data-onboarding="reports-page" className="mb-6 rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{ui.title}</h1>
          </div>
          <Link href="/app/corporate" className="text-sm font-semibold text-teal-700 hover:underline">
            {ui.back}
          </Link>
        </div>
      </div>

      {params.generated ? (
        <div data-onboarding="report-generated" className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {ui.generated}
        </div>
      ) : null}

      {params.error ? (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {Object.prototype.hasOwnProperty.call(ui.errors, params.error) ? ui.errors[params.error as keyof typeof ui.errors] : ui.errorFallback}
        </div>
      ) : null}

      {access.canGenerate ? <section data-onboarding="reports-generate" className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{ui.generateTitle}</h2>
        </div>

        <CorporateReportGeneratorForm action={generateCorporateReportAction} plants={plants} allowGlobal={access.global} labels={ui.form} />
      </section> : null}

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">{ui.columns.code}</th>
              <th className="px-4 py-3">{ui.columns.type}</th>
              <th className="px-4 py-3">{ui.columns.scope}</th>
              <th className="px-4 py-3">{ui.columns.factory}</th>
              <th className="px-4 py-3">{ui.columns.status}</th>
              <th className="px-4 py-3">{ui.columns.period}</th>
              <th className="px-4 py-3">{ui.columns.created}</th>
              <th className="px-4 py-3">{ui.columns.completed}</th>
              <th className="px-4 py-3">{ui.columns.recipients}</th>
              <th className="px-4 py-3">{ui.columns.pdf}</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((report) => (
              <tr key={report.id} className="border-t border-slate-200">
                <td className="px-4 py-3 font-semibold text-slate-900">{report.code}</td>
                <td className="px-4 py-3 font-semibold text-slate-900">{report.type}</td>
                <td className="px-4 py-3">{report.scopeLabel}</td>
                <td className="px-4 py-3">{report.factoryLabel}</td>
                <td className="px-4 py-3">{report.status}</td>
                <td className="px-4 py-3">
                  {ui.periodRange(report.periodStart, report.periodEnd)}
                </td>
                <td className="px-4 py-3">{report.createdAt}</td>
                <td className="px-4 py-3">{report.completedAt}</td>
                <td className="px-4 py-3">{report.recipientsCount}</td>
                <td className="px-4 py-3">
                  {report.pdfUrl ? (
                    <a href={report.pdfUrl} target="_blank" rel="noreferrer" className="font-semibold text-teal-700 hover:underline">
                      {report.pdfFileName}
                    </a>
                  ) : (
                    "-"
                  )}
                </td>
              </tr>
            ))}
            {reports.length === 0 ? (
              <tr className="border-t border-slate-200">
                <td colSpan={10} className="px-4 py-6 text-center text-sm text-slate-500">
                  {ui.empty}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </main>
  );
}
