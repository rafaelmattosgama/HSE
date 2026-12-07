import { defaultLocale, locales } from "@/lib/i18n/routing";

type PickLocaleInput = {
  cookieLocale?: string | null;
  acceptLanguage?: string | null;
  /** Demo mode (DEMO_MODE): English unless the user explicitly chose a language. */
  demoMode?: boolean;
};

function isLocale(value: string | null | undefined): value is (typeof locales)[number] {
  return Boolean(value && locales.includes(value as (typeof locales)[number]));
}

/** Resolution order: explicit ehs_locale cookie > demo default (en) > Accept-Language > default locale. */
export function pickLocale({ cookieLocale, acceptLanguage, demoMode }: PickLocaleInput): string {
  if (isLocale(cookieLocale)) return cookieLocale;
  if (demoMode) return "en";

  if (acceptLanguage) {
    const preferred = acceptLanguage
      .split(",")
      .map((part) => part.trim().split(";")[0]?.toLowerCase().slice(0, 2))
      .find(isLocale);
    if (preferred) return preferred;
  }

  return defaultLocale;
}
