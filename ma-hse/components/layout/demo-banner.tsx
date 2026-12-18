"use client";

import { useState } from "react";
import { switchDemoMode } from "@/lib/demo-mode-client";
import { getDemoModeUi } from "@/lib/demo-mode-ui";

/** Always-visible strip while the user is in demo mode. Rendered by the demo instance only. */
export function DemoBanner({ locale }: { locale: string }) {
  const ui = getDemoModeUi(locale);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");

  async function onExit() {
    setLeaving(true);
    setError("");
    const result = await switchDemoMode(false);
    if (result.ok) {
      window.location.assign(result.redirectTo);
      return;
    }
    setLeaving(false);
    setError(ui.errorGeneric);
  }

  return (
    <div
      role="status"
      data-no-translate
      className="sticky top-0 z-[120] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-400 px-4 py-1 text-center text-sm font-bold text-slate-900"
    >
      <span>{ui.bannerText}</span>
      <button
        type="button"
        onClick={() => void onExit()}
        disabled={leaving}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-slate-900/30 bg-white/80 px-4 text-xs font-semibold uppercase tracking-wide transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {leaving ? ui.leavingDemo : ui.exitDemo}
      </button>
      {error ? <span role="alert" className="text-xs font-medium text-red-800">{error}</span> : null}
    </div>
  );
}
