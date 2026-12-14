import type { AppLocale } from "@/lib/i18n/routing";

// Kept apart from lib/ui-language.ts so client code can read the language list
// without pulling the full UI dictionary into its bundle.
export const DASHBOARD_LANGUAGES = [
  { code: "en", label: "English", flag: "GB" },
  { code: "it", label: "Italiano", flag: "IT" },
  { code: "pt", label: "Português", flag: "PT" },
  { code: "pl", label: "Polski", flag: "PL" },
  { code: "de", label: "Deutsch", flag: "DE" },
  { code: "ro", label: "Română", flag: "RO" },
  { code: "fr", label: "Français", flag: "FR" },
] as const satisfies Array<{ code: AppLocale; label: string; flag: string }>;

export type UiLocale = (typeof DASHBOARD_LANGUAGES)[number]["code"];

const UI_LOCALES: ReadonlySet<string> = new Set(DASHBOARD_LANGUAGES.map((language) => language.code));

export function normalizeUiLocale(locale: string | null | undefined): UiLocale {
  return (locale && UI_LOCALES.has(locale) ? locale : "en") as UiLocale;
}
