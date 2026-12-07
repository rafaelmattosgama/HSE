import { describe, expect, it } from "vitest";
import { pickLocale } from "@/lib/i18n/pick-locale";

describe("pickLocale", () => {
  it("keeps the existing behaviour outside demo mode", () => {
    expect(pickLocale({})).toBe("pt");
    expect(pickLocale({ acceptLanguage: "de-DE,de;q=0.9" })).toBe("de");
    expect(pickLocale({ cookieLocale: "fr", acceptLanguage: "de" })).toBe("fr");
    expect(pickLocale({ cookieLocale: "xx", acceptLanguage: "it" })).toBe("it");
  });

  it("defaults to English in demo mode, beating Accept-Language and the pt default", () => {
    expect(pickLocale({ demoMode: true })).toBe("en");
    expect(pickLocale({ demoMode: true, acceptLanguage: "pt-PT,pt;q=0.9" })).toBe("en");
  });

  it("lets an explicit locale cookie win in demo mode", () => {
    expect(pickLocale({ demoMode: true, cookieLocale: "pt", acceptLanguage: "en" })).toBe("pt");
    expect(pickLocale({ demoMode: true, cookieLocale: "invalid" })).toBe("en");
  });
});
