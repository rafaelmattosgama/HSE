"use client";

import { useRef } from "react";
import { Sparkles } from "lucide-react";
import type { OnboardingWelcomeCopy } from "@/components/onboarding/onboarding-i18n";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

export function WelcomeModal({
  open,
  busy,
  error,
  copy,
  onStart,
  onDismiss,
}: {
  open: boolean;
  busy: boolean;
  error?: string;
  copy: OnboardingWelcomeCopy;
  onStart: () => void;
  onDismiss: () => void;
}) {
  const startButtonRef = useRef<HTMLButtonElement | null>(null);

  if (!open) return null;

  return (
    <Dialog
      aria-labelledby="onboarding-welcome-title"
      aria-describedby="onboarding-welcome-description"
      onClose={onDismiss}
      closeDisabled={busy}
      initialFocusRef={startButtonRef}
      overlayClassName="z-[130] bg-slate-950/55 px-4 py-6 backdrop-blur-[2px]"
      className="app-panel m-auto w-full max-w-lg rounded-2xl p-6 sm:p-7"
      data-no-translate
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--brand-50)] text-[var(--brand-700)]">
        <Sparkles className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 id="onboarding-welcome-title" className="mt-5 text-2xl font-bold text-slate-900">
        {copy.title}
      </h2>
      <p id="onboarding-welcome-description" className="mt-3 text-sm leading-6 text-slate-600">
        {copy.description}
      </p>
      {error ? <p role="alert" className="mt-4 text-sm text-red-700">{error}</p> : null}
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onDismiss} disabled={busy}>
          {copy.dismiss}
        </Button>
        <Button ref={startButtonRef} type="button" onClick={onStart} disabled={busy}>
          {busy ? copy.preparing : copy.start}
        </Button>
      </div>
    </Dialog>
  );
}
