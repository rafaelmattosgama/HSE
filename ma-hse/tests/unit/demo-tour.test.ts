import { describe, expect, it } from "vitest";
import { getDemoScriptSteps } from "@/components/onboarding/demo-scripts";
import {
  DEMO_TOUR_SIDEBAR_COLLAPSED_KEY,
  getDemoStepStatus,
  getDemoTourPausedKey,
  getScriptSections,
  getTourExitMode,
  readDemoTourPaused,
  readStoredFlag,
  writeDemoTourPaused,
  writeStoredFlag,
  type FlagStorage,
} from "@/components/onboarding/demo-tour";
import type { OnboardingStep } from "@/components/onboarding/onboarding-types";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: FlagStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
  return { storage, data };
}

const throwingStorage: FlagStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

function step(id: string, section?: string): OnboardingStep {
  return { id, element: "body", title: `Title ${id}`, description: "Description", section };
}

describe("getScriptSections", () => {
  it("groups consecutive steps under their section, keeping script order and step titles", () => {
    const sections = getScriptSections([step("a", "Start"), step("b", "Dashboard"), step("c", "Dashboard"), step("d", "End")]);
    expect(sections).toEqual([
      { name: "Start", index: 0, steps: [{ index: 0, title: "Title a" }] },
      { name: "Dashboard", index: 1, steps: [{ index: 1, title: "Title b" }, { index: 2, title: "Title c" }] },
      { name: "End", index: 3, steps: [{ index: 3, title: "Title d" }] },
    ]);
  });

  it("keeps a section that comes back later as its own group, and attaches unsectioned steps to the previous one", () => {
    const sections = getScriptSections([step("a", "One"), step("b"), step("c", "Two"), step("d", "One")]);
    expect(sections.map((section) => [section.name, section.steps.map((entry) => entry.index)])).toEqual([
      ["One", [0, 1]],
      ["Two", [2]],
      ["One", [3]],
    ]);
  });

  it("uses the localized section names of the demo scripts (pt for pt, en otherwise)", () => {
    const pt = getScriptSections(getDemoScriptSteps("demo-presentation", "pt", "demo-lis"));
    const en = getScriptSections(getDemoScriptSteps("demo-presentation", "en", "demo-lis"));
    const de = getScriptSections(getDemoScriptSteps("demo-presentation", "de", "demo-lis"));

    expect(pt[0].name).toBe("Início");
    expect(en[0].name).toBe("Start");
    expect(pt.map((section) => section.name)).toContain("Comunicações");
    expect(en.map((section) => section.name)).toContain("Communications");
    expect(de.map((section) => section.name)).toEqual(en.map((section) => section.name));
    // Same grouping in every language.
    expect(en.map((section) => section.steps.length)).toEqual(pt.map((section) => section.steps.length));
  });
});

describe("getDemoStepStatus", () => {
  it("marks the current step, steps up to the furthest reached as visited and the rest as upcoming", () => {
    expect(getDemoStepStatus(3, 3, 5)).toBe("current");
    expect(getDemoStepStatus(0, 3, 5)).toBe("visited");
    expect(getDemoStepStatus(4, 3, 5)).toBe("visited");
    expect(getDemoStepStatus(5, 3, 5)).toBe("visited");
    expect(getDemoStepStatus(6, 3, 5)).toBe("upcoming");
  });

  it("treats every step before the current one as visited even when furthest lags behind", () => {
    expect(getDemoStepStatus(1, 4, 0)).toBe("visited");
    expect(getDemoStepStatus(5, 4, 0)).toBe("upcoming");
  });
});

describe("demo tour storage helpers", () => {
  it("scopes the paused flag per demo script", () => {
    expect(getDemoTourPausedKey("demo-presentation")).toBe("ehs_demo_tour_paused:demo-presentation");
  });

  it("reads and writes the paused flag", () => {
    const { storage, data } = fakeStorage();
    expect(readDemoTourPaused(storage, "demo-training-n3")).toBe(false);

    writeDemoTourPaused(storage, "demo-training-n3", true);
    expect(data.get("ehs_demo_tour_paused:demo-training-n3")).toBe("1");
    expect(readDemoTourPaused(storage, "demo-training-n3")).toBe(true);
    expect(readDemoTourPaused(storage, "demo-training-n1")).toBe(false);

    writeDemoTourPaused(storage, "demo-training-n3", false);
    expect(data.has("ehs_demo_tour_paused:demo-training-n3")).toBe(false);
    expect(readDemoTourPaused(storage, "demo-training-n3")).toBe(false);
  });

  it("reads and writes generic flags such as the collapsed sidebar", () => {
    const { storage } = fakeStorage({ [DEMO_TOUR_SIDEBAR_COLLAPSED_KEY]: "1" });
    expect(readStoredFlag(storage, DEMO_TOUR_SIDEBAR_COLLAPSED_KEY)).toBe(true);
    writeStoredFlag(storage, DEMO_TOUR_SIDEBAR_COLLAPSED_KEY, false);
    expect(readStoredFlag(storage, DEMO_TOUR_SIDEBAR_COLLAPSED_KEY)).toBe(false);
  });

  it("never throws when storage is missing or blocked", () => {
    expect(readDemoTourPaused(null, "demo-presentation")).toBe(false);
    expect(readDemoTourPaused(throwingStorage, "demo-presentation")).toBe(false);
    expect(() => writeDemoTourPaused(null, "demo-presentation", true)).not.toThrow();
    expect(() => writeDemoTourPaused(throwingStorage, "demo-presentation", true)).not.toThrow();
  });
});

describe("getTourExitMode", () => {
  it("pauses demo scripts and dismisses every other tour", () => {
    expect(getTourExitMode("demo-presentation")).toBe("pause");
    expect(getTourExitMode(null)).toBe("dismiss");
    expect(getTourExitMode(undefined)).toBe("dismiss");
  });
});
