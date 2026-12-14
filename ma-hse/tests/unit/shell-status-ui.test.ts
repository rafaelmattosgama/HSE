// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { FLOATING_ALERTS_UI, getFloatingAlertsUi } from "@/lib/floating-alerts-ui";
import { getPageStatusUi } from "@/lib/page-status-ui";
import { getUiDictionary } from "@/lib/ui-language";
import { DASHBOARD_LANGUAGES } from "@/lib/ui-locale";

afterEach(() => { cleanup(); document.documentElement.removeAttribute("data-theme"); window.localStorage.clear(); });

function textEntries(value: Record<string, unknown>) {
  return Object.entries(value).filter(([, entry]) => typeof entry === "string") as Array<[string, string]>;
}

describe("floating alerts UI dictionary", () => {
  it("has every text, non-empty, in the 7 UI languages", () => {
    const englishKeys = Object.keys(FLOATING_ALERTS_UI.en).sort();
    for (const { code } of DASHBOARD_LANGUAGES) {
      const ui = FLOATING_ALERTS_UI[code];
      expect(Object.keys(ui).sort(), code).toEqual(englishKeys);
      for (const [key, text] of textEntries(ui)) expect(text.trim(), `${code}.${key}`).not.toBe("");
      expect(Object.keys(ui.sifPsif).sort(), code).toEqual(Object.keys(FLOATING_ALERTS_UI.en.sifPsif).sort());
      for (const text of Object.values(ui.sifPsif)) expect(text.trim(), code).not.toBe("");
      expect(ui.sifPriority("SIF"), code).toContain("SIF");
      expect(ui.moreAlerts(3), code).toContain("3");
    }
  });

  it("falls back to English for unknown locales and picks plural forms", () => {
    expect(getFloatingAlertsUi("xx")).toBe(FLOATING_ALERTS_UI.en);
    expect(getFloatingAlertsUi(null)).toBe(FLOATING_ALERTS_UI.en);
    expect(getFloatingAlertsUi("pt").moreAlerts(1)).not.toBe(getFloatingAlertsUi("pt").moreAlerts(2).replace("2", "1"));
    expect(getFloatingAlertsUi("pl").moreAlerts(2)).not.toBe(getFloatingAlertsUi("pl").moreAlerts(5).replace("5", "2"));
  });
});

describe("page status UI dictionary", () => {
  it("has every text, non-empty, in the 7 UI languages", () => {
    const englishKeys = Object.keys(getPageStatusUi("en")).sort();
    for (const { code } of DASHBOARD_LANGUAGES) {
      const ui = getPageStatusUi(code);
      expect(Object.keys(ui).sort(), code).toEqual(englishKeys);
      for (const [key, text] of textEntries(ui)) expect(text.trim(), `${code}.${key}`).not.toBe("");
    }
    expect(getPageStatusUi("xx")).toBe(getPageStatusUi("en"));
  });
});

describe("shell texts added for batch 11", () => {
  it("are translated in the 7 UI languages", () => {
    const keys = ["themeToNormal", "themeToSaver", "themeNormalOn", "themeSaverOn", "actionsRequirePlant", "communicationsRequirePlant", "backHome", "newPlant"] as const;
    for (const { code } of DASHBOARD_LANGUAGES) {
      const shell = getUiDictionary(code).shell;
      for (const key of keys) expect(shell[key]?.trim(), `${code}.${key}`).toBeTruthy();
      if (code !== "en") for (const key of keys) expect(shell[key], `${code}.${key}`).not.toBe(getUiDictionary("en").shell[key]);
    }
  });
});

describe("ThemeToggle", () => {
  it("names the next mode and announces the current one with the given labels", () => {
    const labels = getUiDictionary("pt").shell;
    render(createElement(ThemeToggle, { initialTheme: "normal", labels }));
    const button = screen.getByRole("button", { name: labels.themeToSaver });
    expect(button.getAttribute("title")).toBe(labels.themeToSaver);
    expect(button.textContent).toContain(labels.themeNormalOn);

    fireEvent.click(button);
    expect(screen.getByRole("button", { name: labels.themeToNormal }).textContent).toContain(labels.themeSaverOn);
    expect(document.documentElement.getAttribute("data-theme")).toBe("black");
  });
});
