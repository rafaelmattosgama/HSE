import { describe, expect, it } from "vitest";
import { getDemoModeUi } from "@/lib/demo-mode-ui";

const LOCALES = ["pt", "en", "it", "pl", "de", "ro", "fr"];

describe("demo mode texts", () => {
  it("has every text in the 7 languages", () => {
    const keys = Object.keys(getDemoModeUi("pt"));
    for (const locale of LOCALES) {
      const ui = getDemoModeUi(locale);
      expect(Object.keys(ui)).toEqual(keys);
      for (const key of keys) expect(ui[key as keyof typeof ui].trim()).not.toBe("");
    }
  });

  it("falls back to English", () => {
    expect(getDemoModeUi("xx").exitDemo).toBe("Leave demo mode");
    expect(getDemoModeUi("pt").exitDemo).toBe("Sair do modo demo");
  });
});
