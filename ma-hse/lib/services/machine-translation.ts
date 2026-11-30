import { translateForViewer } from "@/lib/services/viewer-translation-service";

export type MachineTranslationItem = { label: string; text: string };

/**
 * Translates the free-text fields of one record into the viewer's language for a
 * read-only "machine translation" view. Only fields whose translation differs from
 * the original are returned, so the result is empty when the text is already in
 * the viewer's language or the translation provider is unavailable.
 */
export async function buildMachineTranslation(
  locale: string,
  fields: Array<{ label: string; text: string | null | undefined }>,
): Promise<MachineTranslationItem[]> {
  const originals = fields.map((field) => field.text?.trim() ?? "");
  if (!originals.some(Boolean)) return [];

  const translated = await translateForViewer(locale, originals);
  return fields.flatMap((field, index) => {
    const original = originals[index];
    const text = translated[index]?.trim() ?? "";
    return original && text && text !== original ? [{ label: field.label, text }] : [];
  });
}
