"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CreateSewoQuick } from "@/components/feature/create-sewo-quick";
import type { SewoLeaveValues } from "@/components/feature/sewo-leave-section";
import { MachineTranslationPanel } from "@/components/feature/machine-translation-panel";
import { ActionSuggestionsPanel } from "@/components/feature/action-suggestions-panel";
import type { MachineTranslationItem } from "@/lib/services/machine-translation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { parseApiResponse } from "@/lib/client-api";
import type { RootCauseGroup, SewoUi } from "@/lib/sewo-ui";
import { getMissingCodeLabel } from "@/lib/record-code-ui";

type Option = {
  id: string;
  name: string;
  code?: string;
};

type WorkerOption = {
  id: string;
  employeeNo: string;
  name: string;
  dept: string | null;
};

type CommunicationActionOption = {
  id: string;
  title: string;
  description: string;
  ownerUserId: string;
  ownerName: string;
  priority: "LOW" | "MEDIUM" | "HIGH";
  category: "CORRECTIVE" | "PREVENTIVE" | "IMPROVEMENT";
  dueDate: string;
  status: string;
};

type SewoAttachmentOption = {
  id: string;
  fileKey: string;
  fileName: string;
  contentType: string;
  caption: string | null;
  downloadUrl: string;
};

type CommunicationOption = {
  id: string;
  codigoCompleto: string | null;
  codigoAbreviado: string | null;
  eventDate: string;
  monthKey: string;
  monthLabel: string;
  typeLabel: string;
  locationLabel: string;
  type: string;
  areaId: string | null;
  workstationId: string | null;
  targetEmployeeId: string | null;
  targetEmployeeName: string | null;
  shiftId: string | null;
  injuryTypeId: string | null;
  bodyPartId: string | null;
  description: string;
  suggestedAction: string | null;
  attachments: SewoAttachmentOption[];
  linkedSewoId: string | null;
  linkedSewoCode: string | null;
  openActions: CommunicationActionOption[];
  leave: SewoLeaveValues;
};

type SewoFormData = {
  id: string;
  codigoSewo: string | null;
  communicationId: string | null;
  eventClassification: string;
  areaId: string | null;
  workstationId: string | null;
  shiftId: string | null;
  analysisDate: string;
  whatText: string;
  whereText: string;
  whoText: string;
  usualWorkYesNo: boolean;
  whichText: string | null;
  howText: string;
  immediateCorrectiveActionText: string;
  templateData: Record<string, unknown>;
  causeCatalogVersionId: string;
  status: string;
  approvalComment: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  attachments: SewoAttachmentOption[];
  linkedActions: CommunicationActionOption[];
};

type SewoRow = {
  id: string;
  codigoSewo: string | null;
  date: string;
  local: string;
  typeLabel: string;
  status: string;
  statusLabel: string;
  updatedAt: string;
  linkedActionCount: number;
  communicationId: string | null;
  performedByName: string;
  description: string;
  formData: SewoFormData;
};

export function SewoWorkspace({
  plant,
  initialSelectedSewoId,
  mode = "list",
  causeCatalogVersionId,
  sewoRows,
  communications,
  areas,
  workstations,
  shifts,
  workers,
  bodyParts,
  injuryTypes,
  actionOwners,
  ui,
  rootCauseGroups,
  canDeleteSewo,
  machineTranslation = [],
  uiLocale = "pt",
  canUseActionSuggestions = false,
  timeZone,
}: {
  plant: string;
  initialSelectedSewoId?: string | null;
  mode?: "list" | "create";
  causeCatalogVersionId?: string;
  sewoRows: SewoRow[];
  communications: CommunicationOption[];
  areas: Option[];
  workstations: Option[];
  shifts: Option[];
  workers: WorkerOption[];
  bodyParts: Option[];
  injuryTypes: Option[];
  actionOwners: Option[];
  ui: SewoUi;
  rootCauseGroups: RootCauseGroup[];
  canDeleteSewo: boolean;
  machineTranslation?: MachineTranslationItem[];
  uiLocale?: string;
  canUseActionSuggestions?: boolean;
  /** The plant's time zone (Plant.timezone). */
  timeZone: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(sewoRows);
  const [deleteTarget, setDeleteTarget] = useState<SewoRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [listMessage, setListMessage] = useState("");
  const selectedSewo = initialSelectedSewoId
    ? sewoRows.find((row) => row.id === initialSelectedSewoId) ?? null
    : null;
  const view = selectedSewo ? "edit" : mode;
  const listHref = `/app/${plant}/sewo`;

  useEffect(() => {
    setRows(sewoRows);
  }, [sewoRows]);

  function deleteDisabledReason(row: SewoRow) {
    if (!canDeleteSewo) return ui.deleteSewoNotAllowed;
    if (row.status !== "DRAFT") return ui.deleteSewoDraftOnly;
    if (row.linkedActionCount > 0) return ui.deleteSewoLinkedActions;
    return null;
  }

  async function deleteSewo(row: SewoRow) {
    setIsDeleting(true);
    setDeleteError("");
    setListMessage("");

    try {
      const response = await fetch(`/api/plants/${plant}/sewo/${row.id}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ updatedAt: row.updatedAt }),
      });
      const json = await parseApiResponse(response);

      if (!response.ok || !json?.ok) {
        throw new Error(json?.message ?? ui.deleteSewoError);
      }

      setRows((currentRows) => currentRows.filter((entry) => entry.id !== row.id));
      setDeleteTarget(null);
      setListMessage(ui.deleteSewoSuccess);
      router.refresh();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : ui.deleteSewoError);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section data-onboarding="sewo-list" className="app-hero rounded-2xl p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{ui.pageTitle}</h1>
          </div>
          {view === "list" ? (
            <Link href={`${listHref}?mode=create`} className={buttonVariants()}>
              {ui.createButton}
            </Link>
          ) : (
            <Link href={listHref} className={buttonVariants({ variant: "secondary" })}>
              {ui.close}
            </Link>
          )}
        </div>
      </section>

      {view === "list" ? (
        <section className="app-panel overflow-x-auto rounded-xl">
          {listMessage ? <p className="px-4 pt-4 text-sm font-medium text-slate-700" role="status">{listMessage}</p> : null}
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{ui.tableDate}</th>
                <th className="px-4 py-3">{ui.tableCode}</th>
                <th className="px-4 py-3">{ui.tableLocation}</th>
                <th className="px-4 py-3">{ui.tableType}</th>
                <th className="px-4 py-3">{ui.tableStatus}</th>
                <th className="px-4 py-3">{ui.tableEdit}</th>
                <th className="px-4 py-3">{ui.tableDelete}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const disabledReason = deleteDisabledReason(row);

                return (
                  <tr key={row.id} className="border-t border-slate-200">
                  <td className="px-4 py-3">{row.date}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900">{row.codigoSewo ?? getMissingCodeLabel(uiLocale)}</td>
                  <td className="px-4 py-3">{row.local}</td>
                  <td className="px-4 py-3">{row.typeLabel}</td>
                  <td className="px-4 py-3">
                    <StatusBadge tone="neutral" className="px-3">{row.statusLabel}</StatusBadge>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`${listHref}?sewoId=${row.id}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>
                      {ui.editButton}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex" title={disabledReason ?? ui.deleteSewo}>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-8 w-8 p-0"
                        disabled={Boolean(disabledReason) || isDeleting}
                        onClick={() => {
                          setDeleteError("");
                          setDeleteTarget(row);
                        }}
                        aria-label={`${ui.deleteSewo} ${row.codigoSewo ?? row.id}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </span>
                  </td>
                  </tr>
                );
              })}
              {rows.length === 0 ? (
                <tr className="border-t border-slate-200">
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-slate-500">{ui.noRecords}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </section>
      ) : null}

      {selectedSewo ? (
        <section data-onboarding="sewo-detail" className="space-y-3">
          <div className="app-panel rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{ui.editSewoTitle}</h2>
                <p className="mt-1 text-sm text-slate-600">{selectedSewo.codigoSewo ?? getMissingCodeLabel(uiLocale)} | {selectedSewo.date} | {selectedSewo.typeLabel} | {selectedSewo.local}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/api/plants/${plant}/sewo/${selectedSewo.id}/report?type=summary&format=pdf`} className="app-toolbar">
                  {ui.exportSummaryReport}
                </Link>
                <Link href={`/api/plants/${plant}/sewo/${selectedSewo.id}/report?type=complete&format=pdf`} className="app-toolbar">
                  {ui.exportCompleteReport}
                </Link>
                <Link href={listHref} className={buttonVariants({ size: "sm", variant: "ghost" })}>
                  {ui.close}
                </Link>
              </div>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <p><span className="font-semibold text-slate-900">{ui.summaryStatus}:</span> {selectedSewo.statusLabel}</p>
                <p className="mt-1"><span className="font-semibold text-slate-900">{ui.summaryPerformedBy}:</span> {selectedSewo.performedByName}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 md:col-span-2">
                <p className="font-semibold text-slate-900">{ui.summaryTitle}</p>
                <p className="mt-1">{selectedSewo.description}</p>
              </div>
            </div>
          </div>
          {selectedSewo.id === initialSelectedSewoId ? <MachineTranslationPanel items={machineTranslation} locale={uiLocale} /> : null}
          {canUseActionSuggestions ? (
            <ActionSuggestionsPanel plantCode={plant} target={{ sewoId: selectedSewo.id }} owners={actionOwners} locale={uiLocale} />
          ) : null}
          <CreateSewoQuick
            initialSewo={selectedSewo.formData}
            causeCatalogVersionId={causeCatalogVersionId}
            communications={communications}
            areas={areas}
            workstations={workstations}
            shifts={shifts}
            workers={workers}
            bodyParts={bodyParts}
            injuryTypes={injuryTypes}
            actionOwners={actionOwners}
            ui={ui}
            rootCauseGroups={rootCauseGroups}
            timeZone={timeZone}
          />
        </section>
      ) : null}

      {view === "create" ? (
        <section className="space-y-3">
          <CreateSewoQuick
            causeCatalogVersionId={causeCatalogVersionId}
            communications={communications}
            areas={areas}
            workstations={workstations}
            shifts={shifts}
            workers={workers}
            bodyParts={bodyParts}
            injuryTypes={injuryTypes}
            actionOwners={actionOwners}
            ui={ui}
            rootCauseGroups={rootCauseGroups}
            timeZone={timeZone}
          />
        </section>
      ) : null}

      {initialSelectedSewoId && !selectedSewo ? (
        <section className="app-panel rounded-2xl p-5">
          <p className="text-sm text-slate-600">{ui.noRecords}</p>
          <Link href={listHref} className={`${buttonVariants({ size: "sm", variant: "secondary" })} mt-4`}>
            {ui.close}
          </Link>
        </section>
      ) : null}

      {deleteTarget ? (
        <Dialog
          aria-labelledby="delete-sewo-title"
          onClose={() => setDeleteTarget(null)}
          closeDisabled={isDeleting}
          overlayClassName="z-[100] bg-slate-950/45 px-4 py-6 backdrop-blur-[2px]"
          className="app-panel m-auto w-full max-w-md rounded-2xl p-6 shadow-2xl"
        >
          <h2 id="delete-sewo-title" className="text-lg font-semibold text-slate-900">{ui.deleteSewoConfirmTitle}</h2>
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800">
            {deleteTarget.codigoSewo ?? "S-EWO"}
          </p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-600">{ui.tableDate}</dt><dd className="font-medium text-slate-900">{deleteTarget.date}</dd></div>
            <div><dt className="text-slate-600">{ui.tableLocation}</dt><dd className="font-medium text-slate-900">{deleteTarget.local}</dd></div>
            <div><dt className="text-slate-600">{ui.tableType}</dt><dd className="font-medium text-slate-900">{deleteTarget.typeLabel}</dd></div>
            <div><dt className="text-slate-600">{ui.tableStatus}</dt><dd className="font-medium text-slate-900">{deleteTarget.statusLabel}</dd></div>
          </dl>
          <p className="mt-4 text-sm leading-6 text-amber-800">{ui.deleteSewoImpact}</p>
          {deleteError ? <p className="mt-3 text-sm font-medium text-red-700" role="alert">{deleteError}</p> : null}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)} disabled={isDeleting}>
              {ui.deleteSewoCancel}
            </Button>
            <Button type="button" variant="destructive" onClick={() => void deleteSewo(deleteTarget)} disabled={isDeleting} aria-busy={isDeleting}>
              {isDeleting ? ui.savingAction : ui.deleteSewo}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
