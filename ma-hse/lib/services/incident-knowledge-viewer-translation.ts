import { translateForViewer } from "@/lib/services/viewer-translation-service";

/**
 * Free-text record fields shown in the viewer's language. Codes, dates, the
 * SIF/PSIF class and the action owner (a person's name) stay as stored.
 */
export const VIEWER_TRANSLATED_RECORD_FIELDS = [
  "department", "workstation", "equipment", "shift", "operationType", "occurrenceDescription",
  "occurrenceMechanism", "injuryType", "bodyPart", "consequence", "immediateCorrectiveAction",
  "lessonsLearned", "previousRelatedOccurrences",
] as const;

type TranslatedRecordField = typeof VIEWER_TRANSLATED_RECORD_FIELDS[number];
type TranslatedCause = { originalCauseLabel: string | null; normalizedCategory: string | null; description: string | null };
type TranslatedAction = { description: string; actionType: string | null };

/** Same order and length as the document's causes and actions. */
export type IncidentKnowledgeViewerTranslation = {
  locale: string;
  incidentType: string | null;
  record: { [Field in TranslatedRecordField]: string | null } | null;
  causes: TranslatedCause[];
  actions: TranslatedAction[];
};

type TranslatableDocument = {
  incidentType: string | null;
  record: ({ [Field in TranslatedRecordField]: string | null } & {
    causes: TranslatedCause[];
    actions: TranslatedAction[];
  }) | null;
};

/**
 * A copy of the document's free text in the viewer's language, for documents
 * nobody is editing. Null when nothing changed (text already in that language,
 * or the provider is unavailable): the stored text is then shown as it is.
 */
export async function translateIncidentKnowledgeForViewer(
  locale: string,
  document: TranslatableDocument,
): Promise<IncidentKnowledgeViewerTranslation | null> {
  const record = document.record;
  const texts: Array<string | null> = [
    document.incidentType,
    ...(record ? VIEWER_TRANSLATED_RECORD_FIELDS.map((field) => record[field]) : []),
    ...(record?.causes ?? []).flatMap((cause) => [cause.originalCauseLabel, cause.normalizedCategory, cause.description]),
    ...(record?.actions ?? []).flatMap((action) => [action.description, action.actionType]),
  ];
  const translated = await translateForViewer(locale, texts);
  if (translated.every((value, index) => value === (texts[index] ?? ""))) return null;

  let cursor = 0;
  // translateForViewer turns null into ""; keep null where nothing was stored.
  const next = () => {
    const index = cursor++;
    return texts[index] === null ? null : translated[index] ?? texts[index];
  };
  const incidentType = next();
  const translatedRecord = record
    ? Object.fromEntries(VIEWER_TRANSLATED_RECORD_FIELDS.map((field) => [field, next()])) as IncidentKnowledgeViewerTranslation["record"]
    : null;
  const causes = (record?.causes ?? []).map(() => ({ originalCauseLabel: next(), normalizedCategory: next(), description: next() }));
  const actions = (record?.actions ?? []).map(() => ({ description: next() ?? "", actionType: next() }));
  return { locale, incidentType, record: translatedRecord, causes, actions };
}
