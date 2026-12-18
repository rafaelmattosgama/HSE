"use client";

import Link from "next/link";
import { ChevronDown, DatabaseZap, GraduationCap, LogOut, Presentation, RotateCcw, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { DemoModeToggle } from "@/components/layout/demo-mode-toggle";
import { DEMO_SCRIPT_COOKIE, type DemoScriptId } from "@/lib/demo-mode";
import { getDemoModeUi } from "@/lib/demo-mode-ui";
import { useOnboarding } from "@/components/onboarding/onboarding-provider";
import { getUserMenuUi } from "@/lib/user-menu-ui";
import { FormMessage } from "@/components/ui/form-message";

type UserMenuProps = {
  userName: string;
  locale?: string;
  /** True in the demo instance (spec §2). */
  demoMode?: boolean;
  /** Training script the user's role has, or null (N2, N4, N5, N6). */
  demoTrainingScript?: DemoScriptId | null;
};

export function UserMenu({ userName, locale = "pt", demoMode = false, demoTrainingScript = null }: UserMenuProps) {
  const ui = getUserMenuUi(locale);
  const demoUi = getDemoModeUi(locale);
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const [resettingDemo, setResettingDemo] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { restartOnboarding, restarting, restartLabel, restartingLabel } = useOnboarding();

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  async function onLogout() {
    setLoggingOut(true);
    setError("");
    if (demoMode) await fetch("/api/demo-mode/deactivate", { method: "POST" }).catch(() => undefined);

    try {
      await signOut({
        redirect: false,
        callbackUrl: "/login",
      });
      window.location.assign("/login");
    } catch {
      setLoggingOut(false);
      setError(ui.logoutError);
    }
  }

  async function onResetDemo() {
    if (!window.confirm(demoUi.resetConfirm)) return;
    setResettingDemo(true);
    setError("");
    try {
      const response = await fetch("/api/demo/reset", { method: "POST" });
      const body = (await response.json().catch(() => null)) as { data?: { redirectTo?: string } } | null;
      if (response.status === 409) throw new Error(demoUi.resetInProgress);
      if (!response.ok || !body?.data?.redirectTo) throw new Error(ui.resetDemoError);
      window.location.assign(body.data.redirectTo);
    } catch (resetError) {
      setResettingDemo(false);
      setError(resetError instanceof Error ? resetError.message : ui.resetDemoError);
    }
  }

  async function onRestartOnboarding() {
    setError("");
    try {
      if (demoMode) {
        // Back to the role tour: forget the demo script picked in the menu.
        document.cookie = `${DEMO_SCRIPT_COOKIE}=; path=/; max-age=0`;
        await restartOnboarding();
        window.location.reload();
        return;
      }
      await restartOnboarding();
      setOpen(false);
    } catch (restartError) {
      setError(restartError instanceof Error ? restartError.message : ui.restartTourError);
    }
  }

  async function onStartDemoScript(script: DemoScriptId) {
    setError("");
    try {
      document.cookie = `${DEMO_SCRIPT_COOKIE}=${script}; path=/; samesite=lax`;
      await restartOnboarding();
      window.location.reload();
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : ui.restartTourError);
    }
  }

  return (
    <div ref={rootRef} className="relative" data-onboarding="user-menu">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
        className="app-toolbar inline-flex items-center gap-2"
      >
        <span data-no-translate className="max-w-28 truncate sm:max-w-40">{userName}</span>
        <ChevronDown className={`h-4 w-4 text-slate-500 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_18px_40px_rgba(15,23,42,0.14)]">
          <div className="border-b border-slate-100 px-3 py-2">
            <p data-no-translate className="truncate text-sm font-semibold text-slate-900">{userName}</p>
          </div>
          <div className="py-1">
            <Link
              href="/app/profile"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <Settings className="h-4 w-4" />
              {ui.settings}
            </Link>
            <button
              type="button"
              onClick={() => void onRestartOnboarding()}
              disabled={restarting}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RotateCcw className="h-4 w-4" />
              <span data-no-translate>{restarting ? restartingLabel : restartLabel}</span>
            </button>
            {demoMode ? (
              <>
                <button
                  type="button"
                  onClick={() => void onStartDemoScript("demo-presentation")}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
                >
                  <Presentation className="h-4 w-4" />
                  <span data-no-translate>{demoUi.startPresentation}</span>
                </button>
                {demoTrainingScript ? (
                  <button
                    type="button"
                    onClick={() => void onStartDemoScript(demoTrainingScript)}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
                  >
                    <GraduationCap className="h-4 w-4" />
                    <span data-no-translate>{demoUi.startTraining}</span>
                  </button>
                ) : null}
              </>
            ) : null}
            <DemoModeToggle active={demoMode} locale={locale} />
            {demoMode ? (
              <button
                type="button"
                onClick={() => void onResetDemo()}
                disabled={resettingDemo}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-amber-800 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <DatabaseZap className="h-4 w-4" />
                <span data-no-translate>{resettingDemo ? ui.resettingDemo : ui.resetDemo}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void onLogout()}
              disabled={loggingOut}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" />
              {loggingOut ? ui.loggingOut : ui.logout}
            </button>
          </div>
          {error ? <FormMessage tone="error" className="px-3 pb-2 text-xs text-red-600">{error}</FormMessage> : null}
        </div>
      ) : null}
    </div>
  );
}
