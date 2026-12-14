import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";

// Shown in place of a record code (communication, S-EWO, report) that has not been generated yet.
// Client-safe and static in the 7 UI languages, because tables, forms and server pages all use it.
const MISSING_CODE: Record<UiLocale, string> = {
  en: "Requires code update",
  pt: "Requer atualização do código",
  it: "Codice da aggiornare",
  pl: "Wymaga aktualizacji kodu",
  de: "Code muss aktualisiert werden",
  ro: "Necesită actualizarea codului",
  fr: "Code à mettre à jour",
};

export function getMissingCodeLabel(locale: string | null | undefined): string {
  return MISSING_CODE[normalizeUiLocale(locale)];
}
