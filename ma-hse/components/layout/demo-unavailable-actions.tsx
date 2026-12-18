"use client";

import { useEffect, useState } from "react";
import { DEMO_EXIT_PATH } from "@/lib/demo-mode";
import { switchDemoMode } from "@/lib/demo-mode-client";
import { getDemoModeUi } from "@/lib/demo-mode-ui";

/** "Back to normal mode" and the automatic refresh of the unavailable page. */
export function DemoUnavailableActions({ locale, refreshAfterMs }: { locale: string; refreshAfterMs: number }) {
  const ui = getDemoModeUi(locale);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => window.location.reload(), refreshAfterMs);
    return () => window.clearTimeout(timer);
  }, [refreshAfterMs]);

  async function onBack() {
    setBusy(true);
    const result = await switchDemoMode(false);
    window.location.assign(result.ok ? result.redirectTo : DEMO_EXIT_PATH);
  }

  return (
    <button
      type="button"
      onClick={() => void onBack()}
      disabled={busy}
      className="mt-6 inline-flex items-center justify-center rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {ui.backToNormal}
    </button>
  );
}
