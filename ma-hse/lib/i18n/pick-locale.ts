import { defaultLocale, locales } from "@/lib/i18n/routing";

type PickLocaleInput = {
  cookieLocale?: string | null;
  acceptLanguage?: string | null;
};

function isLocale(value: string | null | undefined): value is (typeof locales)[number] {
  return Boolean(value && locales.includes(value as (typeof locales)[number]));
}

/** Resolution order: explicit ehs_locale cookie > Accept-Language > default locale. */
export function pickLocale({ cookieLocale, acceptLanguage }: PickLocaleInput): string {
  if (isLocale(cookieLocale)) return cookieLocale;

  if (acceptLanguage) {
    const preferred = acceptLanguage
      .split(",")
      .map((part) => part.trim().split(";")[0]?.toLowerCase().slice(0, 2))
      .find(isLocale);
    if (preferred) return preferred;
  }

  return defaultLocale;
}
