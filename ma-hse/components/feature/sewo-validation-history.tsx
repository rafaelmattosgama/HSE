"use client";

import { useEffect, useState } from "react";
import { Pencil, Share2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { validationDecisionTone } from "@/lib/status-tone";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { requireApiResponse } from "@/lib/client-api";
import { formatDateTime } from "@/lib/format";
import type { SewoUi } from "@/lib/sewo-ui";
import type { SewoValidationHistoryRow } from "@/lib/services/sewo-validation-service";

function statusLabel(status: SewoValidationHistoryRow["status"], ui: SewoUi) {
  return status === "APPROVED" ? ui.n1ValidationValidated : ui.n1ValidationRejected;
}

export function SewoValidationHistory({
  rows: initialRows,
  ui,
  timeZone,
}: {
  rows: SewoValidationHistoryRow[];
  ui: SewoUi;
  /** The plant's time zone (Plant.timezone), or "UTC" when the page covers several plants or none; UTC times are labelled. */
  timeZone: string;
}) {
  const zoneLabel = timeZone === "UTC" ? " UTC" : "";
  const formatWhen = (value: string | null) => (value ? `${formatDateTime(value, { locale: ui.locale, timeZone })}${zoneLabel}` : "-");
  const router = useRouter();
  const [rows, setRows] = useState(initialRows);
  const [editingRow, setEditingRow] = useState<SewoValidationHistoryRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    setRows(initialRows);
  }, [initialRows]);

  async function changeDecision(row: SewoValidationHistoryRow) {
    const approved = row.status === "REJECTED";
    const approvalComment = approved ? "Validated by N1 after Corporate decision change." : "Rejected by N1 after Corporate decision change.";

    setBusyId(row.id);
    setMessage("");

    try {
      const response = await fetch(`/api/plants/${row.plantCode}/sewo/${row.id}/approval`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approved, approvalComment }),
      });
      const result = await requireApiResponse<{ status: SewoValidationHistoryRow["status"]; approvedAt: string | null }>(
        response,
        ui.n1ValidationFailed,
      );
      const decisionAt = result.data?.approvedAt ?? new Date().toISOString();

      setRows((current) => current.map((entry) => entry.id === row.id
        ? { ...entry, status: result.data?.status ?? (approved ? "APPROVED" : "REJECTED"), decisionAt }
        : entry));
      setEditingRow(null);
      setMessage(ui.n1ValidationSaved);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : ui.n1ValidationFailed);
    } finally {
      setBusyId(null);
    }
  }

  async function shareReport(row: SewoValidationHistoryRow) {
    setBusyId(row.id);
    setMessage("");

    try {
      const response = await fetch(`/api/plants/${row.plantCode}/sewo/${row.id}/share`, {
        method: "POST",
      });
      await requireApiResponse(response, ui.n1ValidationFailed);
      setMessage(ui.n1ValidationShareSaved);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : ui.n1ValidationFailed);
    } finally {
      setBusyId(null);
    }
  }

  if (!rows.length) {
    return (
      <div className="app-empty rounded-xl border border-dashed border-slate-300 p-6 text-sm">
        {ui.n1ValidationHistoryEmpty}
      </div>
    );
  }

  const nextStatus = editingRow?.status === "APPROVED" ? "REJECTED" : "APPROVED";

  return (
    <div className="space-y-3">
      {message ? <p role="status" className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 shadow-sm">{message}</p> : null}

      <div className="app-table-shell overflow-x-auto">
        <table className="app-table min-w-[860px]">
          <thead>
            <tr>
              <th>{ui.n1ValidationCreationDate}</th>
              <th>{ui.n1ValidationPlant}</th>
              <th>{ui.n1ValidationDecisionDate}</th>
              <th>{ui.n1ValidationStatus}</th>
              <th>{ui.n1ValidationEdit}</th>
              <th>{ui.n1ValidationShare}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{formatWhen(row.createdAt)}</td>
                <td>
                  <p className="font-medium text-slate-900">{row.plantName}</p>
                  <p className="text-xs text-slate-500">{row.code}</p>
                </td>
                <td>{formatWhen(row.decisionAt)}</td>
                <td>
                  <StatusBadge tone={validationDecisionTone(row.status)}>{statusLabel(row.status, ui).toUpperCase()}</StatusBadge>
                </td>
                <td>
                  <button
                    type="button"
                    className="app-icon-button"
                    onClick={() => setEditingRow(row)}
                    disabled={busyId === row.id}
                    aria-label={`${ui.n1ValidationEdit} ${row.code}`}
                    title={ui.n1ValidationEdit}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className="app-icon-button"
                    onClick={() => void shareReport(row)}
                    disabled={busyId === row.id}
                    aria-label={`${ui.n1ValidationShareReport} ${row.code}`}
                    title={ui.n1ValidationShareReport}
                  >
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editingRow ? (
        <Dialog
          aria-labelledby="sewo-change-decision-title"
          onClose={() => setEditingRow(null)}
          closeDisabled={busyId === editingRow.id}
          overlayClassName="z-[100] bg-slate-950/45 px-4 py-6 backdrop-blur-[2px]"
          className="app-panel m-auto w-full max-w-md rounded-2xl p-6 shadow-2xl"
        >
          <h2 id="sewo-change-decision-title" className="text-lg font-semibold text-slate-900">
            {ui.n1ValidationChangeDecision}
          </h2>
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700">{editingRow.code}</p>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">{ui.n1ValidationCurrentStatus}</dt>
              <dd><StatusBadge tone={validationDecisionTone(editingRow.status)}>{statusLabel(editingRow.status, ui).toUpperCase()}</StatusBadge></dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">{ui.n1ValidationNewStatus}</dt>
              <dd><StatusBadge tone={validationDecisionTone(nextStatus)}>{statusLabel(nextStatus, ui).toUpperCase()}</StatusBadge></dd>
            </div>
          </dl>
          <p className="mt-4 text-sm text-amber-800">{ui.n1ValidationDecisionChangeWarning}</p>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setEditingRow(null)} disabled={busyId === editingRow.id}>
              {ui.n1ValidationCancel}
            </Button>
            <Button type="button" onClick={() => void changeDecision(editingRow)} disabled={busyId === editingRow.id}>
              {busyId === editingRow.id ? ui.n1ValidationSaving : ui.n1ValidationConfirm}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
