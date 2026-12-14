"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bell, X } from "lucide-react";
import { useLocale } from "next-intl";
import { getFloatingAlertsUi } from "@/lib/floating-alerts-ui";
import { cn } from "@/lib/utils";
import type { SifPsifResult } from "@/lib/sewo-sif-psif";
import { SifPsifBadge } from "@/components/feature/sif-psif-badge";

type PendingSewoAlert = {
  id: string;
  code: string;
  plantCode: string;
  plantName: string;
  occurrenceType: string;
  statusLabel: string;
  submittedAt: string;
  sifPsifResult: SifPsifResult;
};

const DISMISSED_STORAGE_KEY = "ma-hse.sewo-n1-validation-alerts.dismissed";

function readDismissedIds() {
  if (typeof window === "undefined") return new Set<string>();

  try {
    const parsed = JSON.parse(window.localStorage.getItem(DISMISSED_STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set<string>();
  }
}

function writeDismissedIds(ids: Set<string>) {
  window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-100)));
}

function getAlertDismissKey(alert: PendingSewoAlert) {
  return `${alert.id}:${alert.submittedAt}`;
}

export function SewoApprovalFloatingAlert({ enabled }: { enabled: boolean }) {
  const ui = getFloatingAlertsUi(useLocale());
  const [alerts, setAlerts] = useState<PendingSewoAlert[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => readDismissedIds());

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    async function loadAlerts() {
      try {
        const response = await fetch("/api/sewo/pending-validation", { cache: "no-store" });
        const json = await response.json();
        if (!response.ok || !json.ok || cancelled) return;
        setAlerts(Array.isArray(json.data) ? json.data : []);
      } catch {
        if (!cancelled) setAlerts([]);
      }
    }

    void loadAlerts();
    const timer = window.setInterval(() => void loadAlerts(), 45_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  const pendingAlerts = useMemo(
    () => alerts.filter((alert) => !dismissed.has(getAlertDismissKey(alert))),
    [alerts, dismissed],
  );
  const visibleAlerts = pendingAlerts.slice(0, 3);

  if (!enabled || !visibleAlerts.length) return null;

  function dismiss(alert: PendingSewoAlert) {
    setDismissed((current) => {
      const next = new Set(current);
      next.add(getAlertDismissKey(alert));
      writeDismissedIds(next);
      return next;
    });
  }

  return (
    // Positioned by the floating alert tray in the app layout.
    <div className="space-y-2">
      {visibleAlerts.map((alert, index) => {
        const priority = alert.sifPsifResult === "SIF" || alert.sifPsifResult === "PSIF";

        return (
          // Phones show one card; the count below stands for the rest.
          <section key={alert.id} className={cn("rounded-2xl border border-amber-200 bg-white/95 p-4 shadow-2xl backdrop-blur", index > 0 && "hidden sm:block")}>
            <div className="flex items-start gap-3">
              <div className={cn("rounded-full p-2", priority ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700")}>
                {priority ? <AlertTriangle className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-slate-900">{ui.sewoPending}</p>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{alert.code}</span>
                  <SifPsifBadge result={alert.sifPsifResult}>
                    {ui.sifPsif[alert.sifPsifResult]}
                  </SifPsifBadge>
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {ui.plant}: <span className="font-semibold">{alert.plantName}</span> · {ui.type}: <span className="font-semibold">{alert.occurrenceType}</span> · {ui.status}: <span className="font-semibold">{alert.statusLabel}</span>
                </p>
                {priority ? (
                  <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                    {ui.sifPriority(ui.sifPsif[alert.sifPsifResult])}
                  </p>
                ) : null}
                <Link href={`/app/${alert.plantCode}/validation`} className="mt-3 inline-flex rounded-lg bg-[var(--primary)] px-3 py-2 text-sm font-semibold !text-[var(--primary-foreground)] hover:bg-[var(--brand-800)]">
                  {ui.openValidation}
                </Link>
              </div>
              <button
                type="button"
                onClick={() => dismiss(alert)}
                className="-m-1.5 rounded-full p-2.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 pointer-coarse:-m-2.5 pointer-coarse:p-3.5"
                aria-label={ui.closeSewoAlert}
                title={ui.close}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>
        );
      })}
      {pendingAlerts.length > 1 ? (
        <p className="ml-auto w-fit rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow ring-1 ring-slate-200 sm:hidden">{ui.moreAlerts(pendingAlerts.length - 1)}</p>
      ) : null}
    </div>
  );
}
