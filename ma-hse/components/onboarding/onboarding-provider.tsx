"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getOnboardingSteps } from "@/components/onboarding/onboarding-config";
import { DemoTourSidebar } from "@/components/onboarding/demo-script-index";
import { getBrowserStorage, getTourExitMode, readDemoTourPaused, writeDemoTourPaused } from "@/components/onboarding/demo-tour";
import { getOnboardingCopy } from "@/components/onboarding/onboarding-i18n";
import { OnboardingTour } from "@/components/onboarding/onboarding-tour";
import type { OnboardingState, OnboardingUserContext } from "@/components/onboarding/onboarding-types";
import { WelcomeModal } from "@/components/onboarding/welcome-modal";

type OnboardingContextValue = {
  restartOnboarding: () => Promise<void>;
  restarting: boolean;
  restartLabel: string;
  restartingLabel: string;
};

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

async function onboardingRequest(path: string, init?: RequestInit): Promise<OnboardingState> {
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    throw new Error("ONBOARDING_REQUEST_FAILED");
  }

  return payload.data as OnboardingState;
}

export function OnboardingProvider({
  children,
  userContext,
}: {
  children: React.ReactNode;
  userContext: OnboardingUserContext;
}) {
  const [state, setState] = useState<OnboardingState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const progressSequenceRef = useRef(0);
  const copy = useMemo(() => getOnboardingCopy(userContext.locale), [userContext.locale]);
  const steps = useMemo(() => getOnboardingSteps(userContext), [userContext]);
  const demoScript = userContext.demoScript ?? null;
  // Demo scripts only: the presenter can pause the tour (kept across reloads) and come back to the same step.
  const [paused, setPaused] = useState(() => (demoScript ? readDemoTourPaused(getBrowserStorage(), demoScript) : false));
  const [furthestStep, setFurthestStep] = useState(0);
  const setPausedFlag = useCallback((value: boolean) => {
    setPaused(value);
    if (demoScript) writeDemoTourPaused(getBrowserStorage(), demoScript, value);
  }, [demoScript]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    void onboardingRequest("/api/me/onboarding")
      .then((nextState) => {
        if (!cancelled) setState(nextState);
      })
      .catch(() => {
        if (!cancelled) setError(copy.requestError);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [copy.requestError]);

  const start = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      setState(await onboardingRequest("/api/me/onboarding/start", { method: "POST" }));
      setPausedFlag(false);
      setFurthestStep(0);
    } catch {
      setError(copy.requestError);
    } finally {
      setBusy(false);
    }
  }, [copy.requestError, setPausedFlag]);

  const dismiss = useCallback(async () => {
    progressSequenceRef.current += 1;
    setBusy(true);
    setError("");
    try {
      setState(await onboardingRequest("/api/me/onboarding/dismiss", { method: "POST" }));
      setPausedFlag(false);
    } catch {
      setError(copy.requestError);
    } finally {
      setBusy(false);
    }
  }, [copy.requestError, setPausedFlag]);

  const move = useCallback((step: number) => {
    const requestSequence = ++progressSequenceRef.current;
    setState((current) => current ? { ...current, currentOnboardingStep: step } : current);
    setFurthestStep((furthest) => Math.max(furthest, step));
    void onboardingRequest("/api/me/onboarding/progress", {
      method: "PATCH",
      body: JSON.stringify({ step }),
    })
      .then((persisted) => {
        setState((current) => {
          if (requestSequence !== progressSequenceRef.current || current?.status !== "IN_PROGRESS") return current;
          return persisted;
        });
      })
      .catch(() => {
        setError(copy.requestError);
      });
  }, [copy.requestError]);

  const complete = useCallback(async () => {
    progressSequenceRef.current += 1;
    setBusy(true);
    setError("");
    try {
      setState(await onboardingRequest("/api/me/onboarding/complete", { method: "POST" }));
    } catch {
      setError(copy.requestError);
    } finally {
      setBusy(false);
    }
  }, [copy.requestError]);

  const restart = useCallback(async () => {
    progressSequenceRef.current += 1;
    setBusy(true);
    setError("");
    try {
      const nextState = await onboardingRequest("/api/me/onboarding/restart", { method: "POST" });
      setState(nextState);
      setPausedFlag(false);
      setFurthestStep(0);
    } catch {
      setError(copy.requestError);
      throw new Error(copy.requestError);
    } finally {
      setBusy(false);
    }
  }, [copy.requestError, setPausedFlag]);

  const contextValue = useMemo(() => ({
    restartOnboarding: restart,
    restarting: busy,
    restartLabel: copy.menu.restart,
    restartingLabel: copy.menu.restarting,
  }), [busy, copy.menu.restart, copy.menu.restarting, restart]);
  const welcomeOpen = !loading && state?.status === "NOT_STARTED";
  const tourActive = !loading && state?.status === "IN_PROGRESS";
  const currentStep = state?.currentOnboardingStep ?? 0;
  const exitMode = getTourExitMode(demoScript);
  const pause = useCallback(() => setPausedFlag(true), [setPausedFlag]);
  const resume = useCallback(() => setPausedFlag(false), [setPausedFlag]);
  // Jumping to a step (sidebar list, previous, next) also resumes a paused tour.
  const jump = useCallback((step: number) => {
    setPausedFlag(false);
    move(step);
  }, [move, setPausedFlag]);
  // In demo mode the popover close button pauses, so its label says so.
  const tourCopy = useMemo(
    () => (exitMode === "pause" ? { ...copy.tour, exit: copy.demoTour.pauseTour } : copy.tour),
    [copy.demoTour.pauseTour, copy.tour, exitMode],
  );

  return (
    <OnboardingContext.Provider value={contextValue}>
      {children}
      <WelcomeModal open={welcomeOpen} busy={busy} error={error} copy={copy.welcome} onStart={start} onDismiss={dismiss} />
      <OnboardingTour
        active={tourActive && !paused}
        currentStep={currentStep}
        steps={steps}
        copy={tourCopy}
        onMove={move}
        onComplete={complete}
        onExit={exitMode === "pause" ? pause : dismiss}
        taskCardPlacement={demoScript ? "left" : "right"}
      />
      {tourActive && demoScript ? (
        <DemoTourSidebar
          steps={steps}
          currentStep={currentStep}
          furthestStep={furthestStep}
          paused={paused}
          busy={busy}
          tourCopy={copy.tour}
          copy={copy.demoTour}
          onPause={pause}
          onResume={resume}
          onJump={jump}
          onEnd={dismiss}
        />
      ) : null}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const context = useContext(OnboardingContext);
  if (!context) throw new Error("useOnboarding must be used within OnboardingProvider");
  return context;
}
