"use client";

import { useLocale } from "next-intl";
import { getPageStatusUi } from "@/lib/page-status-ui";
import { getUiModuleNames } from "@/lib/ui-module-names";

export default function DashboardError({ reset }: { reset: () => void }) {
  const locale = useLocale();
  const ui = getPageStatusUi(locale);
  return (
    <section className="app-card max-w-2xl" role="alert">
      <p className="app-section-eyebrow">{getUiModuleNames(locale).safetyDashboard}</p>
      <h1 className="mt-2 text-xl font-black text-slate-950">{ui.dashboardFailed}</h1>
      <p className="mt-2 text-sm text-slate-600">{ui.retryHint}</p>
      <button
        type="button"
        onClick={reset}
        className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
      >
        {ui.tryAgain}
      </button>
    </section>
  );
}
