import { describe, expect, it } from "vitest";
import { pickLocale } from "@/lib/i18n/pick-locale";

describe("pickLocale", () => {
  it("keeps the existing behaviour outside demo mode", () => {
    expect(pickLocale({})).toBe("pt");
    expect(pickLocale({ acceptLanguage: "de-DE,de;q=0.9" })).toBe("de");
    expect(pickLocale({ cookieLocale: "fr", acceptLanguage: "de" })).toBe("fr");
    expect(pickLocale({ cookieLocale: "xx", acceptLanguage: "it" })).toBe("it");
  });

  it("has no demo-only rule: the demo follows the normal locale order", () => {
    expect(pickLocale({ acceptLanguage: "pt-PT,pt;q=0.9" })).toBe("pt");
    expect(pickLocale({ cookieLocale: "pt", acceptLanguage: "en" })).toBe("pt");
  });
});
