import type { OnboardingStep } from "@/components/onboarding/onboarding-types";

export type DemoScriptSection = {
  name: string;
  /** First step index of the section. */
  index: number;
  steps: Array<{ index: number; title: string }>;
};

export type DemoStepStatus = "current" | "visited" | "upcoming";

export type FlagStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const DEMO_TOUR_SIDEBAR_COLLAPSED_KEY = "ehs_demo_tour_sidebar_collapsed";

/**
 * Groups consecutive steps by section, in script order. A section that comes back later
 * starts a new group (so order is preserved); a step without a section joins the previous group.
 */
export function getScriptSections(steps: OnboardingStep[]): DemoScriptSection[] {
  const sections: DemoScriptSection[] = [];
  steps.forEach((step, index) => {
    const entry = { index, title: step.title };
    const last = sections[sections.length - 1];
    if (last && (!step.section || step.section === last.name)) {
      last.steps.push(entry);
      return;
    }
    sections.push({ name: step.section ?? "", index, steps: [entry] });
  });
  return sections;
}

/** A step is visited once the presenter has been on it (or past it); upcoming otherwise. */
export function getDemoStepStatus(index: number, currentStep: number, furthestStep: number): DemoStepStatus {
  if (index === currentStep) return "current";
  return index <= Math.max(currentStep, furthestStep) ? "visited" : "upcoming";
}

/** Demo scripts pause on the popover close button; every other tour is dismissed by it. */
export function getTourExitMode(demoScript: string | null | undefined): "pause" | "dismiss" {
  return demoScript ? "pause" : "dismiss";
}

export function getDemoTourPausedKey(demoScript: string) {
  return `ehs_demo_tour_paused:${demoScript}`;
}

/** localStorage when available (null on the server or when the browser blocks it). */
export function getBrowserStorage(): FlagStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredFlag(storage: FlagStorage | null | undefined, key: string) {
  try {
    return storage?.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function writeStoredFlag(storage: FlagStorage | null | undefined, key: string, value: boolean) {
  try {
    if (value) storage?.setItem(key, "1");
    else storage?.removeItem(key);
  } catch {
    // Storage blocked (private mode, quota): the flag simply does not survive a reload.
  }
}

export function readDemoTourPaused(storage: FlagStorage | null | undefined, demoScript: string) {
  return readStoredFlag(storage, getDemoTourPausedKey(demoScript));
}

export function writeDemoTourPaused(storage: FlagStorage | null | undefined, demoScript: string, paused: boolean) {
  writeStoredFlag(storage, getDemoTourPausedKey(demoScript), paused);
}
