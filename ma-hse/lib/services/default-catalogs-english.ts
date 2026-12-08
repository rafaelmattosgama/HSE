import { MasterDataEntityType, MasterDataTranslationField, MasterDataTranslationStatus, Prisma } from "@prisma/client";
import { DEFAULT_INJURY_TYPES, LEGACY_PT_INJURY_TYPES } from "@/lib/defaults/injury-types";
import { DEFAULT_PROFESSIONAL_RISKS, DEFAULT_PROFESSIONAL_RISK_LEGACY_PT_NAMES } from "@/lib/defaults/professional-risks";
import { prisma } from "@/lib/prisma";
import { generalCatalogKey } from "@/lib/services/general-settings-service";
import { hashMasterDataSource } from "@/lib/services/master-data-translation-service";

export type DefaultCatalogsEnglishSummary = {
  risksRenamed: number;
  injuryTypesRenamed: number;
  generalRiskItemsRenamed: number;
  generalInjuryItemsRenamed: number;
  skippedCustomized: number;
};

const RISK_ENGLISH_BY_CODE: Readonly<Record<string, string>> = Object.fromEntries(
  DEFAULT_PROFESSIONAL_RISKS.map((risk) => [risk.code, risk.name]),
);

// Same code formats as the static injury translations in lib/public-report.ts (kept local on purpose).
export function injuryTypeIndexFromCode(code?: string | null): number | null {
  if (!code) return null;
  const standard = code.match(/^IT(\d{2})$/i);
  if (standard) return Number(standard[1]) - 1;
  const plant = code.match(/-IT-(\d{3})$/i);
  if (plant) return Number(plant[1]) - 1;
  return null;
}

/** English name for a risk row that still holds the untouched Portuguese default; null otherwise. */
export function englishNameForDefaultRisk(code: string, name: string): string | null {
  const legacy = DEFAULT_PROFESSIONAL_RISK_LEGACY_PT_NAMES[code];
  if (!legacy || name !== legacy) return null;
  const english = RISK_ENGLISH_BY_CODE[code];
  // Identical in both languages: nothing to rename.
  return english && english !== name ? english : null;
}

/** English name for an injury row that still holds the untouched Portuguese default; null otherwise. */
export function englishNameForDefaultInjury(code: string, name: string): string | null {
  const index = injuryTypeIndexFromCode(code);
  if (index === null || index < 0 || index >= LEGACY_PT_INJURY_TYPES.length) return null;
  if (name !== LEGACY_PT_INJURY_TYPES[index]) return null;
  // Identical in both languages (e.g. "Hematoma"): nothing to rename.
  return DEFAULT_INJURY_TYPES[index] !== name ? DEFAULT_INJURY_TYPES[index] : null;
}

function isDefaultRiskCode(code: string) {
  return code in DEFAULT_PROFESSIONAL_RISK_LEGACY_PT_NAMES;
}

function isDefaultInjuryCode(code: string) {
  const index = injuryTypeIndexFromCode(code);
  return index !== null && index >= 0 && index < LEGACY_PT_INJURY_TYPES.length;
}

type CatalogItem = { code?: unknown; name?: unknown; [key: string]: unknown };

/** Renames the aligned untouched items of a stored general catalog; null when the value is not an array or nothing changes. */
export function renameGeneralCatalogItems(
  value: unknown,
  resolve: (code: string, name: string) => string | null,
): { items: unknown[]; renamed: number } | null {
  if (!Array.isArray(value)) return null;
  let renamed = 0;
  const items = value.map((item) => {
    const row = item as CatalogItem;
    if (!row || typeof row.code !== "string" || typeof row.name !== "string") return item;
    const english = resolve(row.code, row.name);
    if (!english || english === row.name) return item;
    renamed += 1;
    return { ...row, name: english };
  });
  return renamed > 0 ? { items, renamed } : null;
}

function isAlreadyEnglish(code: string, name: string) {
  if (RISK_ENGLISH_BY_CODE[code] === name) return true;
  const index = injuryTypeIndexFromCode(code);
  return index !== null && DEFAULT_INJURY_TYPES[index] === name;
}

export async function migrateDefaultCatalogsToEnglish(options: { apply: boolean }): Promise<DefaultCatalogsEnglishSummary> {
  const { apply } = options;
  const summary: DefaultCatalogsEnglishSummary = {
    risksRenamed: 0,
    injuryTypesRenamed: 0,
    generalRiskItemsRenamed: 0,
    generalInjuryItemsRenamed: 0,
    skippedCustomized: 0,
  };

  const risks = await prisma.riskTheme.findMany({ select: { id: true, code: true, name: true } });
  for (const risk of risks) {
    if (!isDefaultRiskCode(risk.code)) continue;
    const english = englishNameForDefaultRisk(risk.code, risk.name);
    if (!english) {
      if (!isAlreadyEnglish(risk.code, risk.name)) summary.skippedCustomized += 1;
      continue;
    }
    summary.risksRenamed += 1;
    if (!apply) continue;
    await prisma.$transaction(async (tx) => {
      const sourceHash = hashMasterDataSource(english);
      const now = new Date();
      await tx.riskTheme.update({ where: { id: risk.id }, data: { name: english, sourceLanguage: "en" } });
      const key = (locale: string) => ({
        entityType_entityId_field_locale: {
          entityType: MasterDataEntityType.RISK_THEME,
          entityId: risk.id,
          field: MasterDataTranslationField.NAME,
          locale,
        },
      });
      const base = { entityType: MasterDataEntityType.RISK_THEME, entityId: risk.id, field: MasterDataTranslationField.NAME };
      // Portuguese users keep today's text; manual rows are never overwritten by the AI flow.
      const pt = {
        value: risk.name,
        sourceHash,
        status: MasterDataTranslationStatus.COMPLETED,
        isManual: true,
        translatedAt: now,
        attempts: 0,
        lastError: null,
      };
      await tx.masterDataTranslation.upsert({ where: key("pt"), create: { ...base, locale: "pt", ...pt }, update: pt });
      const en = { value: english, sourceHash, status: MasterDataTranslationStatus.COMPLETED, isManual: false, translatedAt: now };
      await tx.masterDataTranslation.upsert({ where: key("en"), create: { ...base, locale: "en", ...en }, update: en });
      // Other completed translations describe the same concept: keep the value, only re-hash against the new source.
      await tx.masterDataTranslation.updateMany({
        where: {
          ...base,
          locale: { notIn: ["pt", "en"] },
          status: MasterDataTranslationStatus.COMPLETED,
          value: { not: null },
        },
        data: { sourceHash },
      });
    });
  }

  const injuries = await prisma.injuryType.findMany({ select: { id: true, code: true, name: true } });
  for (const injury of injuries) {
    if (!isDefaultInjuryCode(injury.code)) continue;
    const english = englishNameForDefaultInjury(injury.code, injury.name);
    if (!english) {
      if (!isAlreadyEnglish(injury.code, injury.name)) summary.skippedCustomized += 1;
      continue;
    }
    summary.injuryTypesRenamed += 1;
    if (apply) await prisma.injuryType.update({ where: { id: injury.id }, data: { name: english } });
  }

  for (const [type, resolve] of [
    ["riskTheme", englishNameForDefaultRisk],
    ["injuryType", englishNameForDefaultInjury],
  ] as const) {
    const parameter = await prisma.systemParameter.findFirst({ where: { plantId: null, key: generalCatalogKey(type) } });
    if (!parameter) continue;
    const result = renameGeneralCatalogItems(parameter.valueJson, resolve);
    if (!result) continue;
    if (type === "riskTheme") summary.generalRiskItemsRenamed += result.renamed;
    else summary.generalInjuryItemsRenamed += result.renamed;
    if (apply) {
      await prisma.systemParameter.update({ where: { id: parameter.id }, data: { valueJson: result.items as Prisma.InputJsonValue } });
    }
  }

  return summary;
}
