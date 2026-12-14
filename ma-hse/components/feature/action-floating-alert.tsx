"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ClipboardCheck, Clock3, X } from "lucide-react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { requireApiResponse } from "@/lib/client-api";
import { FormMessage } from "@/components/ui/form-message";
import { getFloatingAlertsUi } from "@/lib/floating-alerts-ui";
import { cn } from "@/lib/utils";

type ActionFloatingAlertItem = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  actionUrl: string;
};

function getAlertIcon(title: string) {
  if (title.includes("fora de prazo")) return AlertTriangle;
  if (title.includes("3 dias")) return Clock3;
  return ClipboardCheck;
}

export function ActionFloatingAlert({ enabled }: { enabled: boolean }) {
  const ui = getFloatingAlertsUi(useLocale());
  const [alerts, setAlerts] = useState<ActionFloatingAlertItem[]>([]);
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  // Alerts already on screen when the user opened one: the panel stays hidden
  // until a new alert arrives, so it does not cover the page they navigated to.
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!enabled) {
      setAlerts([]);
      return;
    }

    let cancelled = false;

    async function loadAlerts() {
      try {
        const response = await fetch("/api/notifications/actions", { cache: "no-store" });
        const json = await response.json();
        if (!response.ok || !json.ok || cancelled) return;
        setAlerts(Array.isArray(json.data) ? json.data : []);
      } catch {
        if (!cancelled) setAlerts([]);
      }
    }

    void loadAlerts();
    const timer = window.setInterval(() => void loadAlerts(), 30_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  const visibleAlerts = useMemo(() => alerts.slice(0, 3), [alerts]);

  const hasNewAlert = alerts.some((alert) => !dismissedIds.includes(alert.id));
  if (!enabled || visibleAlerts.length === 0 || !hasNewAlert) {
    return null;
  }

  function openAlert(notificationId: string) {
    setDismissedIds(alerts.map((alert) => alert.id));
    setAlerts((current) => current.filter((alert) => alert.id !== notificationId));
    // Opening the action counts as reading the alert; keepalive lets the
    // request finish even if the navigation unloads the page.
    void fetch("/api/notifications/actions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ notificationIds: [notificationId] }),
      keepalive: true,
    }).catch(() => undefined);
  }

  async function acknowledge(notificationIds: string[]) {
    setBusyIds(notificationIds);
    setMessage("");

    try {
      const response = await fetch("/api/notifications/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notificationIds }),
      });
      await requireApiResponse<{ updated: number }>(response, ui.updateActionFailed);

      setAlerts((current) => current.filter((alert) => !notificationIds.includes(alert.id)));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : ui.updateActionFailed);
    } finally {
      setBusyIds([]);
    }
  }

  return (
    // Positioned by the floating alert tray in the app layout.
    <div className="space-y-3">
      {visibleAlerts.map((alert, index) => {
        const Icon = getAlertIcon(alert.title);
        const isBusy = busyIds.includes(alert.id);
        const isOverdue = alert.title.includes("fora de prazo");

        return (
          <section
            key={alert.id}
            // Phones show one card; the count below stands for the rest.
            className={cn("rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-2xl backdrop-blur", index > 0 && "hidden sm:block")}
          >
            <div className="flex items-start gap-3">
              <div className={`rounded-full p-2 ${isOverdue ? "bg-red-100 text-red-700" : "bg-sky-100 text-sky-700"}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p data-no-translate className="text-sm font-semibold text-slate-900">{alert.title}</p>
                <p data-no-translate className="mt-2 whitespace-pre-line text-sm text-slate-700">{alert.body}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Link
                    href={alert.actionUrl}
                    onClick={() => openAlert(alert.id)}
                    className="inline-flex rounded-lg bg-[var(--primary)] px-3 py-2 text-sm font-semibold !text-[var(--primary-foreground)] hover:bg-[var(--brand-800)]"
                  >
                    {ui.openAction}
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void acknowledge([alert.id])}
                    disabled={isBusy}
                  >
                    {isBusy ? ui.updating : ui.markRead}
                  </Button>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {ui.generatedAt} {alert.createdAt.replace("T", " ").slice(0, 16)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void acknowledge([alert.id])}
                className="-m-1.5 rounded-full p-2.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 pointer-coarse:-m-2.5 pointer-coarse:p-3.5"
                aria-label={ui.markActionAlertRead}
                title={ui.markRead}
                disabled={isBusy}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>
        );
      })}
      {message ? <FormMessage tone="error" className="rounded-lg bg-white px-3 py-2 text-sm text-rose-700 shadow">{message}</FormMessage> : null}
      {alerts.length > 1 ? (
        <div className="flex items-center justify-end gap-3">
          <p className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow ring-1 ring-slate-200 sm:hidden">{ui.moreAlerts(alerts.length - 1)}</p>
          <Button
            type="button"
            size="sm"
            onClick={() => void acknowledge(alerts.map((alert) => alert.id))}
            disabled={busyIds.length > 0}
          >
            {busyIds.length > 0 ? ui.updating : ui.markAllRead}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
