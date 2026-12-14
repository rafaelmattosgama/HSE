"use client";

import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getActionSuggestionsUi } from "@/lib/action-suggestions-ui";
import type { ActionSuggestionView, GenerateSuggestionsResult, SuggestionTarget } from "@/lib/services/action-suggestion-service";
import { FormMessage } from "@/components/ui/form-message";

type Owner = { id: string; name: string };
type Mode = { kind: "accept"; id: string } | { kind: "reject"; id: string } | null;

async function readJson<T>(response: Response) {
  const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: T; message?: string } | null;
  if (!response.ok || !body?.ok) throw new Error(body?.message ?? "request_failed");
  return body.data as T;
}

export function ActionSuggestionsPanel({ plantCode, target, owners, locale = "pt" }: {
  plantCode: string;
  target: SuggestionTarget;
  owners: Owner[];
  locale?: string;
}) {
  const ui = getActionSuggestionsUi(locale);
  const baseUrl = `/api/plants/${plantCode}/action-suggestions`;
  const query = "sewoId" in target ? `sewoId=${target.sewoId}` : `communicationId=${target.communicationId}`;
  const [items, setItems] = useState<ActionSuggestionView[]>([]);
  const [notice, setNotice] = useState<GenerateSuggestionsResult["notice"]>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<Mode>(null);
  const [form, setForm] = useState({ title: "", description: "", ownerUserId: "", dueDate: "", priority: "MEDIUM", reason: "" });

  const load = useCallback(async () => {
    setItems(await readJson<ActionSuggestionView[]>(await fetch(`${baseUrl}?${query}`)));
  }, [baseUrl, query]);

  useEffect(() => {
    load().catch(() => setError(ui.error));
  }, [load, ui.error]);

  async function generate() {
    setBusy(true); setError(""); setNotice(null);
    try {
      const result = await readJson<GenerateSuggestionsResult>(await fetch(baseUrl, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(target),
      }));
      setItems(result.suggestions);
      setNotice(result.notice);
    } catch {
      setError(ui.error);
    } finally {
      setBusy(false);
    }
  }

  function open(next: Mode, suggestion?: ActionSuggestionView) {
    setMode(next);
    setError("");
    setForm({ title: suggestion?.title ?? "", description: suggestion?.description ?? "", ownerUserId: "", dueDate: "", priority: "MEDIUM", reason: "" });
  }

  async function decide(id: string, body: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      await readJson(await fetch(`${baseUrl}/${id}/decision`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      }));
      setMode(null);
      await load();
    } catch (decisionError) {
      setError(decisionError instanceof Error && decisionError.message !== "request_failed" ? decisionError.message : ui.error);
    } finally {
      setBusy(false);
    }
  }

  const pending = items.filter((item) => item.status === "PENDING");
  const decided = items.filter((item) => item.status !== "PENDING");

  return (
    <section data-testid="action-suggestions" className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-sm text-slate-700">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-amber-900">
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
            {ui.title}
          </h3>
          <p className="mt-1 text-xs text-slate-500">{ui.intro}</p>
        </div>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void generate()}>
          {busy && !mode ? ui.generating : items.length ? ui.regenerate : ui.generate}
        </Button>
      </div>

      {notice ? <FormMessage className="mt-3 rounded-lg bg-white px-3 py-2 text-slate-600">{ui.notices[notice]}</FormMessage> : null}
      {error ? <p role="alert" className="mt-3 text-rose-700">{error}</p> : null}
      {!pending.length && !decided.length && !notice ? <p className="mt-3 text-slate-500">{ui.empty}</p> : null}

      <div className="mt-3 space-y-3">
        {pending.map((item) => (
          <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">{item.title}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{ui.categories[item.category]}</span>
            </div>
            <p className="mt-1 whitespace-pre-line">{item.description}</p>
            <p className="mt-1 text-xs text-slate-500">{item.rationale}</p>
            <ul className="mt-2 space-y-0.5 text-xs text-slate-500">
              {item.sources.map((source, index) => (
                <li key={index}>
                  {ui.basedOn}: {[
                    source.appliedStatus ? `${ui.appliedMeasure} (${ui.appliedStatus[source.appliedStatus as "ONGOING" | "CLOSED"]})` : null,
                    source.sourcePlantName || (source.appliedStatus ? null : ui.historicalReport),
                    source.sourceCode,
                  ].filter(Boolean).join(" · ")}
                  {source.matchedCause ? ` (${ui.sameCause})` : ""} — {source.measureText}
                </li>
              ))}
            </ul>

            {mode?.id === item.id && mode.kind === "accept" ? (
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                <label className="md:col-span-2">
                  <span className="mb-1 block text-xs font-medium">{ui.titleLabel}</span>
                  <input className="app-field w-full" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
                </label>
                <label className="md:col-span-2">
                  <span className="mb-1 block text-xs font-medium">{ui.descriptionLabel}</span>
                  <textarea className="app-field w-full" rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
                </label>
                <label>
                  <span className="mb-1 block text-xs font-medium">{ui.owner}</span>
                  <select aria-label={ui.owner} className="app-field w-full" value={form.ownerUserId} onChange={(event) => setForm({ ...form, ownerUserId: event.target.value })}>
                    <option value="">{ui.selectOwner}</option>
                    {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-medium">{ui.dueDate}</span>
                  <input aria-label={ui.dueDate} type="date" className="app-field w-full" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
                </label>
                <label>
                  <span className="mb-1 block text-xs font-medium">{ui.priority}</span>
                  <select className="app-field w-full" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                    {(["LOW", "MEDIUM", "HIGH"] as const).map((priority) => <option key={priority} value={priority}>{ui.priorities[priority]}</option>)}
                  </select>
                </label>
                <div className="flex items-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || !form.ownerUserId || !form.dueDate}
                    onClick={() => void decide(item.id, {
                      decision: "ACCEPT", title: form.title, description: form.description,
                      ownerUserId: form.ownerUserId, dueDate: form.dueDate, priority: form.priority,
                    })}
                  >
                    {ui.createAction}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>{ui.cancel}</Button>
                </div>
              </div>
            ) : mode?.id === item.id && mode.kind === "reject" ? (
              <div className="mt-3 space-y-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium">{ui.rejectReason}</span>
                  <textarea aria-label={ui.rejectReason} className="app-field w-full" rows={2} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} />
                </label>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" disabled={busy || form.reason.trim().length < 3}
                    onClick={() => void decide(item.id, { decision: "REJECT", reason: form.reason.trim() })}>
                    {ui.confirmReject}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>{ui.cancel}</Button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <Button type="button" size="sm" onClick={() => open({ kind: "accept", id: item.id }, item)}>{ui.accept}</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => open({ kind: "reject", id: item.id }, item)}>{ui.reject}</Button>
              </div>
            )}
          </article>
        ))}
      </div>

      {decided.length ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{ui.decided}</p>
          <ul className="mt-1 space-y-1 text-xs text-slate-600">
            {decided.map((item) => (
              <li key={item.id}>
                {item.title} — {ui.statuses[item.status]}
                {item.createdActionId ? (
                  <> · <Link className="font-semibold text-sky-700 underline" href={`/app/${plantCode}/actions/${item.createdActionId}`}>{ui.openAction}</Link></>
                ) : null}
                {item.decisionReason ? ` · ${item.decisionReason}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
