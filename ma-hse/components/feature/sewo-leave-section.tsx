"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { parseApiResponse } from "@/lib/client-api";
import type { SewoLeaveCopy } from "@/lib/sewo-ui";
import type { SewoLeaveSummary } from "@/lib/services/sewo-service";

export type SewoLeaveValues = {
  expectedReturnDate: string | null;
  returnDate: string | null;
  hasLeave: boolean;
  leaveOngoing: boolean;
  lostDays: number | null;
  classification: "MINOR" | "SERIOUS" | "FATAL" | null;
  isFatal: boolean;
};

export function SewoLeaveSection({
  plantCode,
  sewoId,
  initial,
  copy,
}: {
  plantCode: string;
  sewoId: string | null;
  initial: SewoLeaveValues;
  copy: SewoLeaveCopy;
}) {
  const [saved, setSaved] = useState<SewoLeaveValues>(initial);
  const [expectedReturnDate, setExpectedReturnDate] = useState(initial.expectedReturnDate ?? "");
  const [returnDate, setReturnDate] = useState(initial.returnDate ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const classificationLabel =
    saved.classification === "FATAL"
      ? copy.fatal
      : saved.classification === "SERIOUS"
        ? copy.serious
        : saved.classification === "MINOR"
          ? copy.minor
          : null;

  async function save() {
    if (!sewoId) return;
    setSaving(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`/api/plants/${plantCode}/sewo/${sewoId}/leave`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedReturnDate: expectedReturnDate || null,
          returnDate: returnDate || null,
        }),
      });
      const json = await parseApiResponse<SewoLeaveSummary>(response);

      if (!response.ok || !json?.ok || !json.data) {
        throw new Error(json?.message ?? copy.save);
      }

      const data = json.data;
      setSaved((current) => ({
        ...current,
        expectedReturnDate: data.expectedReturnDate,
        returnDate: data.returnDate,
        hasLeave: data.hasLeave,
        leaveOngoing: data.leaveOngoing,
        lostDays: data.lostDays,
        classification: data.classification,
      }));
      setExpectedReturnDate(data.expectedReturnDate ?? "");
      setReturnDate(data.returnDate ?? "");
      setMessage(copy.saved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.save);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="app-card-muted space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{copy.title}</h3>
        {saved.leaveOngoing ? (
          <StatusBadge tone="warning" className="px-2 py-0.5">{copy.ongoing}</StatusBadge>
        ) : null}
      </div>

      {saved.isFatal ? (
        <p className="text-sm text-slate-700">{copy.fatalNoDates}</p>
      ) : !sewoId ? (
        <p className="text-sm text-slate-700">{copy.saveFirst}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{copy.expectedReturnDate}</span>
            <input
              type="date"
              value={expectedReturnDate}
              onChange={(event) => setExpectedReturnDate(event.target.value)}
              className="app-field w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{copy.returnDate}</span>
            <input
              type="date"
              value={returnDate}
              onChange={(event) => setReturnDate(event.target.value)}
              className="app-field w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>
      )}

      {saved.hasLeave || saved.isFatal ? (
        <dl className="grid gap-2 text-sm text-slate-700 md:grid-cols-2">
          {saved.lostDays !== null ? (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{copy.lostDays}</dt>
              <dd className="font-semibold text-slate-900">{saved.lostDays}</dd>
            </div>
          ) : null}
          {classificationLabel ? (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{copy.classification}</dt>
              <dd className="font-semibold text-slate-900">{classificationLabel}</dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <p className="text-sm text-slate-700">{copy.noLeave}</p>
      )}

      <p className="text-xs text-slate-500">{copy.help}</p>

      {sewoId && !saved.isFatal ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => void save()} disabled={saving}>
            {copy.save}
          </Button>
          {message ? <span role="status" className="text-sm text-emerald-700">{message}</span> : null}
          {error ? <span role="alert" className="text-sm text-red-700">{error}</span> : null}
        </div>
      ) : null}
    </section>
  );
}
