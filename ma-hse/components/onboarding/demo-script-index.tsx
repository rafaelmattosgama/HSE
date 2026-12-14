"use client";

import { Check, ChevronLeft, ChevronRight, ListOrdered, PanelRightClose, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DEMO_TOUR_SIDEBAR_COLLAPSED_KEY,
  getBrowserStorage,
  getDemoStepStatus,
  getScriptSections,
  readStoredFlag,
  writeStoredFlag,
} from "@/components/onboarding/demo-tour";
import { formatOnboardingCopy, type DemoTourCopy, type OnboardingTourCopy } from "@/components/onboarding/onboarding-i18n";
import type { OnboardingStep } from "@/components/onboarding/onboarding-types";

// driver.js turns pointer events off for the whole page while a step is shown (".driver-active *"),
// so the sidebar re-enables them to stay usable above the tour overlay.
const ABOVE_TOUR_OVERLAY = "z-[10001] pointer-events-auto! [&_*]:pointer-events-auto!";
const buttonBase =
  "inline-flex items-center justify-center gap-1 rounded-xl border bg-white px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40";
const controlButton = `${buttonBase} border-slate-200 text-slate-700 hover:bg-slate-50`;
const dangerButton = `${buttonBase} border-red-200 text-red-700 hover:bg-red-50`;

/**
 * Demo scripts: fixed, collapsible sidebar on the right edge. Lists every section and step,
 * lets the presenter jump anywhere, pause the tour to use the app freely and resume it later.
 * Sits between the top bar and the AI assistant launcher so neither is covered.
 */
export function DemoTourSidebar({
  steps,
  currentStep,
  furthestStep,
  paused,
  busy,
  tourCopy,
  copy,
  onPause,
  onResume,
  onJump,
  onEnd,
}: {
  steps: OnboardingStep[];
  currentStep: number;
  furthestStep: number;
  paused: boolean;
  busy: boolean;
  tourCopy: OnboardingTourCopy;
  copy: DemoTourCopy;
  onPause: () => void;
  onResume: () => void;
  onJump: (step: number) => void;
  onEnd: () => void;
}) {
  const [collapsed, setCollapsed] = useState(() => readStoredFlag(getBrowserStorage(), DEMO_TOUR_SIDEBAR_COLLAPSED_KEY));
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const currentStepRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    currentStepRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [currentStep, collapsed]);

  if (!steps.length) return null;
  const lastStep = steps.length - 1;
  const step = Math.min(Math.max(0, currentStep), lastStep);
  const progress = formatOnboardingCopy(tourCopy.progress, { current: step + 1, total: steps.length });
  const setCollapsedFlag = (value: boolean) => {
    setCollapsed(value);
    writeStoredFlag(getBrowserStorage(), DEMO_TOUR_SIDEBAR_COLLAPSED_KEY, value);
  };

  if (collapsed) {
    return (
      <aside
        aria-label={copy.panelLabel}
        data-no-translate
        style={{ pointerEvents: "auto" }}
        className={`fixed right-0 top-1/2 -translate-y-1/2 text-sm ${ABOVE_TOUR_OVERLAY}`}
      >
        <button
          type="button"
          aria-expanded={false}
          aria-label={copy.expand}
          title={copy.expand}
          onClick={() => setCollapsedFlag(false)}
          className="flex flex-col items-center gap-2 rounded-l-2xl border border-r-0 border-slate-200 bg-white px-1.5 py-3 text-slate-700 shadow-[0_8px_20px_rgba(15,23,42,0.15)] transition hover:bg-slate-50"
        >
          <ListOrdered className="h-4 w-4" aria-hidden />
          {paused ? <Pause className="h-4 w-4 text-amber-600" aria-hidden /> : null}
          <span className="text-xs font-semibold [writing-mode:vertical-rl]">
            {step + 1}/{steps.length}
          </span>
        </button>
      </aside>
    );
  }

  const sections = getScriptSections(steps);

  return (
    <aside
      aria-label={copy.panelLabel}
      data-no-translate
      style={{ pointerEvents: "auto" }}
      className={`fixed bottom-40 right-0 top-28 flex w-72 max-w-[calc(100vw-1rem)] flex-col rounded-l-2xl border border-r-0 border-slate-200 bg-white text-sm shadow-[0_18px_40px_rgba(15,23,42,0.2)] ${ABOVE_TOUR_OVERLAY}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
        <p aria-live="polite" className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {progress}
        </p>
        <button
          type="button"
          aria-expanded
          aria-label={copy.collapse}
          title={copy.collapse}
          onClick={() => setCollapsedFlag(true)}
          className="-m-1.5 rounded-lg p-2.5 text-slate-500 transition hover:bg-slate-100 pointer-coarse:-m-2.5 pointer-coarse:p-3.5"
        >
          <PanelRightClose className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {paused ? (
        <p role="status" className="mx-3 mt-2 rounded-xl bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
          {copy.paused}
        </p>
      ) : null}

      <div className="grid grid-cols-3 gap-1.5 px-3 py-2">
        <button type="button" onClick={paused ? onResume : onPause} className={controlButton}>
          {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
          {paused ? copy.resume : copy.pause}
        </button>
        <button type="button" disabled={step <= 0} onClick={() => onJump(step - 1)} className={controlButton}>
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          {tourCopy.previous}
        </button>
        <button type="button" disabled={step >= lastStep} onClick={() => onJump(step + 1)} className={controlButton}>
          {tourCopy.next}
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>

      <nav aria-label={tourCopy.sectionsTitle} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <ol className="space-y-2">
          {sections.map((section) => (
            <li key={section.index}>
              {section.name ? (
                <p className="px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{section.name}</p>
              ) : null}
              <ol>
                {section.steps.map((entry) => {
                  const status = getDemoStepStatus(entry.index, step, furthestStep);
                  return (
                    <li key={entry.index}>
                      <button
                        type="button"
                        ref={status === "current" ? currentStepRef : undefined}
                        aria-current={status === "current" ? "step" : undefined}
                        onClick={() => onJump(entry.index)}
                        className={`flex w-full items-start gap-2 rounded-xl px-2 py-1.5 text-left transition hover:bg-slate-50 ${
                          status === "current"
                            ? "bg-[var(--brand-50)] font-semibold text-[var(--brand-700)]"
                            : status === "visited"
                              ? "text-slate-500"
                              : "text-slate-800"
                        }`}
                      >
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden>
                          {status === "visited" ? (
                            <Check className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <span className={`rounded-full ${status === "current" ? "h-2 w-2 bg-[var(--brand-700)]" : "h-1.5 w-1.5 bg-slate-300"}`} />
                          )}
                        </span>
                        <span>{entry.title}</span>
                        {status === "visited" ? <span className="sr-only"> ({copy.visited})</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ol>
      </nav>

      <div className="border-t border-slate-100 px-3 py-2">
        {confirmingEnd ? (
          <div>
            <p className="text-xs text-slate-600">{copy.endConfirm}</p>
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmingEnd(false)} className={controlButton}>
                {copy.cancel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmingEnd(false);
                  onEnd();
                }}
                className={dangerButton}
              >
                {copy.confirmEnd}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingEnd(true)}
            className={`${dangerButton} w-full`}
          >
            {copy.end}
          </button>
        )}
      </div>
    </aside>
  );
}
