"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { getAgentAuditUi } from "@/lib/agent-audit-ui";

type AuditResult = "success" | "blocked" | "error";

type AgentAuditLog = {
  id: string;
  createdAt: string;
  userId: string | null;
  plantCode: string | null;
  role: string | null;
  eventType: string | null;
  toolName: string | null;
  confirmationId: string | null;
  requestId: string | null;
  result: AuditResult | string | null;
  messageLength: number | null;
  mode: string | null;
  errorCode: string | null;
  status: string | null;
  summary: string | null;
  inputSummary: Record<string, unknown> | null;
  outputSummary: Record<string, unknown> | null;
};

type AgentAuditResponse = {
  access: {
    scope: "global" | "plant";
    role: string;
    plantCode: string;
    canFilterUser: boolean;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  logs: AgentAuditLog[];
};

const RESULT_OPTIONS = ["", "success", "blocked", "error"] as const;

function formatDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(value));
}

function buildSummary(log: AgentAuditLog) {
  const parts = [
    log.mode ? `mode=${log.mode}` : null,
    log.errorCode ? `error=${log.errorCode}` : null,
    log.status ? `status=${log.status}` : null,
    typeof log.messageLength === "number" ? `messageLength=${log.messageLength}` : null,
    log.summary ? `summary=${log.summary}` : null,
  ].filter(Boolean);

  const output = log.outputSummary ? Object.entries(log.outputSummary).map(([key, value]) => `${key}=${String(value)}`) : [];
  return [...parts, ...output].join(" | ") || "-";
}

export function AgentAuditLogViewer({ plantCode }: { plantCode: string }) {
  const locale = useLocale();
  const ui = getAgentAuditUi(locale);
  const [requestState, setRequestState] = useState<{
    query: string;
    data: AgentAuditResponse | null;
    error: string;
  }>({ query: "", data: null, error: "" });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    dateFrom: "",
    dateTo: "",
    eventType: "",
    toolName: "",
    result: "",
    requestId: "",
    userId: "",
  });

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "25");
    for (const [key, value] of Object.entries(filters)) {
      if (value.trim()) params.set(key, value.trim());
    }
    return params.toString();
  }, [filters, page]);
  const loading = requestState.query !== query;
  const data = requestState.data;
  const error = loading ? "" : requestState.error;

  useEffect(() => {
    let cancelled = false;

    fetch(`/api/plants/${plantCode}/agent-audit?${query}`)
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok || !json.ok) {
          throw new Error(json.message ?? ui.loadFailed);
        }
        return json.data as AgentAuditResponse;
      })
      .then((payload) => {
        if (!cancelled) setRequestState({ query, data: payload, error: "" });
      })
      .catch((err) => {
        if (!cancelled) {
          setRequestState((current) => ({
            query,
            data: current.data,
            error: err instanceof Error ? err.message : ui.loadFailed,
          }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [plantCode, query, ui.loadFailed]);

  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  }

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid gap-3 md:grid-cols-4">
          <label className="space-y-1 text-xs font-medium text-slate-600">
            {ui.dateFrom}
            <input type="date" value={filters.dateFrom} onChange={(event) => updateFilter("dateFrom", event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs font-medium text-slate-600">
            {ui.dateTo}
            <input type="date" value={filters.dateTo} onChange={(event) => updateFilter("dateTo", event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs font-medium text-slate-600">
            {ui.eventType}
            <input value={filters.eventType} onChange={(event) => updateFilter("eventType", event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs font-medium text-slate-600">
            {ui.tool}
            <input value={filters.toolName} onChange={(event) => updateFilter("toolName", event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs font-medium text-slate-600">
            {ui.result}
            <select value={filters.result} onChange={(event) => updateFilter("result", event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {RESULT_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option ? ui.resultLabels[option] : ui.all}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium text-slate-600">
            {ui.requestId}
            <input value={filters.requestId} onChange={(event) => updateFilter("requestId", event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          {data?.access.canFilterUser ? (
            <label className="space-y-1 text-xs font-medium text-slate-600">
              {ui.userId}
              <input value={filters.userId} onChange={(event) => updateFilter("userId", event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </label>
          ) : null}
          <div className="flex items-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setFilters({ dateFrom: "", dateTo: "", eventType: "", toolName: "", result: "", requestId: "", userId: "" });
                setPage(1);
              }}
            >
              {ui.clearFilters}
            </Button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 text-sm text-slate-600">
          <span>{loading ? ui.loading : ui.events(data?.pagination.total ?? 0)}</span>
          {data ? <span>{ui.page(data.pagination.page, data.pagination.totalPages)}</span> : null}
        </div>

        {error ? <FormMessage tone="error" className="p-5 text-sm text-red-700">{error}</FormMessage> : null}

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{ui.timestamp}</th>
                <th className="px-4 py-3">{ui.user}</th>
                <th className="px-4 py-3">{ui.plant}</th>
                <th className="px-4 py-3">{ui.role}</th>
                <th className="px-4 py-3">{ui.event}</th>
                <th className="px-4 py-3">{ui.result}</th>
                <th className="px-4 py-3">{ui.tool}</th>
                <th className="px-4 py-3">{ui.confirmation}</th>
                <th className="px-4 py-3">{ui.request}</th>
                <th className="px-4 py-3">{ui.summary}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.logs.map((log) => (
                <tr key={log.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{formatDate(log.createdAt, locale)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{log.userId ?? "-"}</td>
                  <td className="px-4 py-3 text-slate-700">{log.plantCode ?? "-"}</td>
                  <td className="px-4 py-3 text-slate-700">{log.role ?? "-"}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{log.eventType ?? "-"}</td>
                  <td className="px-4 py-3 text-slate-700">{log.result ? ui.resultLabels[log.result as keyof typeof ui.resultLabels] ?? log.result : "-"}</td>
                  <td className="px-4 py-3 text-slate-700">{log.toolName ?? "-"}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{log.confirmationId ?? "-"}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{log.requestId ?? "-"}</td>
                  <td className="max-w-md px-4 py-3 text-xs text-slate-600">{buildSummary(log)}</td>
                </tr>
              ))}
              {!loading && data?.logs.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-slate-500">
                    {ui.empty}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <Button type="button" variant="secondary" disabled={loading || page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>
            {ui.previous}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={loading || !data || page >= data.pagination.totalPages}
            onClick={() => setPage((current) => current + 1)}
          >
            {ui.next}
          </Button>
        </div>
      </div>
    </section>
  );
}
