import type { OnboardingStep } from "@/components/onboarding/onboarding-types";

type StepCopy = { title: string; description: string };

/** A demo script step: an onboarding step with its copy and section name in pt and en (other UI languages fall back to en). */
export type DemoScriptStep = Omit<OnboardingStep, "title" | "description" | "section"> & {
  section: { pt: string; en: string };
  copy: { pt: StepCopy; en: StepCopy };
};
