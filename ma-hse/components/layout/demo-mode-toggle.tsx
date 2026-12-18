"use client";

import { FlaskConical } from "lucide-react";
import { useState } from "react";
import { demoSwitchErrorMessage, switchDemoMode } from "@/lib/demo-mode-client";
import { getDemoModeUi } from "@/lib/demo-mode-ui";

/** "Demo mode" switch in the user menu, for every role (spec §2). */
export function DemoModeToggle({ active, locale }: { active: boolean; locale: string }) {
  const ui = getDemoModeUi(locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onToggle() {
    setBusy(true);
    setError("");
    const result = await switchDemoMode(!active);
    if (result.ok) {
      window.location.assign(result.redirectTo);
      return;
    }
    setBusy(false);
    setError(demoSwitchErrorMessage(result.errorCode, ui));
  }

  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={active}
        onClick={() => void onToggle()}
        disabled={busy}
        className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4" />
          <span data-no-translate>{busy ? (active ? ui.leavingDemo : ui.activating) : ui.toggleLabel}</span>
        </span>
        <span aria-hidden className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${active ? "bg-amber-500" : "bg-slate-300"}`}>
          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${active ? "left-[18px]" : "left-0.5"}`} />
        </span>
      </button>
      {error ? <p role="alert" className="px-3 pb-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
