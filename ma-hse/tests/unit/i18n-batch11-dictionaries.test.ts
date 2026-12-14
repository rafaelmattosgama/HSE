// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAgentQuickActions } from "@/lib/agent/intents";
import { buildMonthBuckets, limitDashboardMonthBucketsToObserved } from "@/lib/dashboard-visualization";
import { buildEnvironmentDashboardPlant, type EnvironmentMonthlyInputRecord } from "@/lib/environment-dashboard";
import { formatShortMonthYear } from "@/lib/format";
import { AGENT_AUDIT_UI } from "@/lib/agent-audit-ui";
import { CORPORATE_REPORTS_UI } from "@/lib/corporate-reports-ui";
import { getMonthShortLabels, MONTHLY_INPUTS_UI } from "@/lib/monthly-inputs-ui";
import { getPublicReportText } from "@/lib/public-report";
import { getMissingCodeLabel } from "@/lib/record-code-ui";
import { getUiDictionary } from "@/lib/ui-language";
import { DASHBOARD_LANGUAGES } from "@/lib/ui-locale";

let locale = "de";
vi.mock("next-intl", () => ({ useLocale: () => locale }));

import { CorporateReportGeneratorForm } from "@/components/feature/corporate-report-generator-form";
import { EnvironmentDashboardBoard } from "@/components/feature/environment-dashboard-board";
import { PlantMonthlyInputsForm } from "@/components/feature/plant-monthly-inputs-form";

afterEach(() => { cleanup(); locale = "de"; vi.unstubAllGlobals(); });

/** Every leaf of a dictionary as [path, text]; functions are called with sample arguments. */
function leaves(value: unknown, prefix = ""): Array<[string, string]> {
  if (typeof value === "function") {
    const sample = { year: 2026, indicatorsCreated: 1, indicatorsUpdated: 2, monthlyValuesCreated: 3, monthlyValuesUpdated: 4, rowsIgnored: 5, warnings: [1] };
    const args = Array.from({ length: value.length }, (_, index) => (value.length === 1 && /importSummary/.test(prefix) ? sample : index + 2));
    return [[prefix, String((value as (...input: unknown[]) => unknown)(...args))]];
  }
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key));
  return [[prefix, String(value)]];
}

describe.each([
  ["monthly inputs", MONTHLY_INPUTS_UI],
  ["agent audit", AGENT_AUDIT_UI],
  ["corporate reports", CORPORATE_REPORTS_UI],
] as const)("%s UI dictionary", (_name, dictionary) => {
  it("has the same keys, all non-empty, in the 7 UI languages", () => {
    const englishKeys = leaves(dictionary.en).map(([key]) => key);
    for (const { code } of DASHBOARD_LANGUAGES) {
      const entries = leaves(dictionary[code]);
      expect(entries.map(([key]) => key), code).toEqual(englishKeys);
      for (const [key, text] of entries) expect(text.trim(), `${code}.${key}`).not.toBe("");
    }
  });
});

describe("Portuguese UI dictionary", () => {
  // Terms that are the same in both languages. Anything else equal to English means a key
  // exists only in "en" and falls back to English in the main language of the platform.
  const SAME_IN_PORTUGUESE = new Set(["S-EWO", "SMAT", "Admin", "Menu", "Inputs", "Fatal", "Total", "Global", "Circular", "Pareto", "SIF", "PSIF", "ABC", "ABF", "NFC + QR"]);

  it("has no key left to the English fallback", () => {
    const english = new Map(leaves(getUiDictionary("en")));
    const fallbacks = leaves(getUiDictionary("pt"))
      .filter(([key, text]) => /[a-z]{2}/i.test(text) && english.get(key) === text && !SAME_IN_PORTUGUESE.has(text))
      .map(([key]) => key);
    expect(fallbacks).toEqual([]);
  });
});

describe("small static labels added in batch 11", () => {
  it("translates the missing-code label, the quick actions and the public photo texts", () => {
    const english = getAgentQuickActions("en").map((action) => action.label);
    for (const { code } of DASHBOARD_LANGUAGES) {
      expect(getMissingCodeLabel(code).trim(), code).not.toBe("");
      const labels = getAgentQuickActions(code).map((action) => action.label);
      expect(labels, code).toHaveLength(7);
      if (code !== "en") expect(labels, code).not.toEqual(english);
      const text = getPublicReportText(code).text;
      for (const key of ["photoAttach", "photoHelp", "photoRemove", "photoInvalidType", "photoTooLarge", "photoTooMany", "photoTotalTooLarge", "photoUploadFailed"] as const) {
        expect(text[key]?.trim(), `${code}.${key}`).toBeTruthy();
      }
    }
    expect(getPublicReportText("pt").text.photoUploadFailed).toBe("Não foi possível guardar a fotografia. Tente novamente ou submeta sem fotografia.");
  });

  it("names the months in the UI language", () => {
    expect(getMonthShortLabels("en")[0]).toBe("Jan");
    expect(getMonthShortLabels("de")[2]).toMatch(/^Mär/);
    expect(getMonthShortLabels("pt")[1]).toMatch(/^Fev/);
    expect(new Set(getMonthShortLabels("fr")).size).toBe(12);
  });
});

describe("screens follow the UI language", () => {
  it("shows the monthly inputs form in German", () => {
    render(createElement(PlantMonthlyInputsForm, { plantCode: "de01", initialYear: 2026, initialMonths: [], initialIndicatorConfig: [], initialCustomRows: [] }));
    expect(screen.getByText("Monatliche Werksdaten")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Monatliche Eingaben speichern/ })).toBeTruthy();
    expect(screen.queryByText("Monthly Plant Inputs")).toBeNull();
  });

  it("labels the report generator with the labels the page passes", () => {
    render(createElement(CorporateReportGeneratorForm, { action: vi.fn(), plants: [{ id: "p1", code: "fr01", name: "Usine" }], allowGlobal: false, labels: CORPORATE_REPORTS_UI.fr.form }));
    expect(screen.getByRole("button", { name: "Générer et partager" })).toBeTruthy();
    expect(screen.getByText("Synthèse hebdomadaire")).toBeTruthy();
    expect(screen.queryByText("Generate and share")).toBeNull();
  });
});

describe("month labels and numbers follow the UI language", () => {
  function environmentRow(month: number, energyConsumedMwh: number) {
    return { year: 2026, month, workerCount: 10, spillsNumber: 1, energyConsumedMwh } as unknown as EnvironmentMonthlyInputRecord;
  }

  it("names chart months in the UI language and keeps English unchanged", () => {
    expect(["en-US", "pt", "de", "fr"].map((code) => formatShortMonthYear(2026, 12, code))).toEqual(["Dec 2026", "Dez 2026", "Dez 2026", "Déc 2026"]);
    expect(formatShortMonthYear(2026, 3, "de")).toBe("Mär 2026");

    const january = new Date("2026-01-01T00:00:00.000Z");
    expect(buildMonthBuckets(january, new Date("2026-02-28T23:59:59.999Z")).map((bucket) => bucket.label)).toEqual(["Jan 2026", "Feb 2026"]);
    const observed = limitDashboardMonthBucketsToObserved(buildMonthBuckets(january, new Date("2026-12-31T23:59:59.999Z"), "pt"), { now: new Date("2026-08-15T00:00:00.000Z"), partialLabel: "parcial" });
    expect(observed.at(-1)?.label).toBe("Ago 2026 (parcial)");

    const plant = { id: "p1", code: "pl01", name: "Plant 1", rows: [environmentRow(3, 1)] };
    expect(buildEnvironmentDashboardPlant(plant).months[0].label).toBe("Mar 2026");
    expect(buildEnvironmentDashboardPlant({ ...plant, locale: "de" }).months[0].label).toBe("Mär 2026");
  });

  it("formats the environment dashboard numbers and units in Portuguese", () => {
    locale = "pt";
    const plant = buildEnvironmentDashboardPlant({ id: "p1", code: "pl01", name: "Plant 1", rows: [environmentRow(3, 12345.6)], locale: "pt" });
    render(createElement(EnvironmentDashboardBoard, {
      title: "Dashboard de Ambiente",
      scopeLabel: "Plant 1",
      periodLabel: "2026",
      plants: [plant],
      labels: getUiDictionary("pt").dashboard,
    }));
    const text = document.body.textContent ?? "";
    expect(text).toContain("12.345,6");
    expect(text).not.toContain("12,345.6");
    expect(text).toContain("eventos");
    expect(text).not.toMatch(/\bevents\b/);
  });
});
