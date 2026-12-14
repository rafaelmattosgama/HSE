import { describe, expect, it, vi } from "vitest";

import { getActionSuggestionsUi } from "@/lib/action-suggestions-ui";
import { getAlertsUi } from "@/lib/alerts-ui";
import { getBackupUi } from "@/lib/backup-ui";
import { getKpiImportUi } from "@/lib/kpi-import-ui";
import { getLocalizedActionsUi } from "@/lib/services/actions-ui-localization";
import { getLocalizedCommunicationUi } from "@/lib/services/communication-ui-localization";
import { getLocalizedN0MasterDataUi } from "@/lib/services/master-data-ui-localization";
import { getLocalizedSewoUi } from "@/lib/services/sewo-ui-localization";
import { getSmatUi } from "@/lib/smat-ui";
import { getTrainingUi } from "@/lib/training-ui";
import { getUiDictionary } from "@/lib/ui-language";
import { getUserMenuUi } from "@/lib/user-menu-ui";

// S-EWO root-cause labels are still machine-translated (their text is stored in analyses).
vi.mock("@/lib/services/viewer-translation-service", () => ({
  translateForViewer: vi.fn(async (_locale: string, texts: string[]) => texts),
}));

// Static dictionaries must cover every interface language: a leaf equal to English means the
// screen would show English (the DOM translator used to hide these gaps). The fireEquipment
// section is owned by the fire-safety module and is checked separately.
const IDENTICAL_BY_DESIGN: Record<string, string[]> = {
  shared: ["modules.sewo", "modules.smat", "modules.admin", "dashboard.pareto", "dashboard.kpiSif", "dashboard.kpiPsif"],
  it: ["shell.menu", "dashboard.record", "dashboard.max"],
  pl: ["shell.menu", "competences.requirementColumnStatus", "competences.typeColumnStatus"],
  de: [
    "dashboard.globalScope",
    "competences.employeeNameColumn",
    "competences.formTrainerName",
    "competences.assessmentMethodSimulator",
    "competences.profileNameLabel",
    "competences.requirementColumnStatus",
    "competences.typeColumnCode",
    "competences.typeColumnName",
    "competences.typeColumnStatus",
    "competences.typeFieldCode",
    "competences.typeFieldName",
  ],
  ro: [
    "dashboard.record",
    "dashboard.card",
    "dashboard.rootCauseTotal",
    "dashboard.globalScope",
    "dashboard.indicator",
    "dashboard.circular",
    "dashboard.total",
    "competences.assessmentResultCompetent",
    "competences.assessmentMethodSimulator",
  ],
  fr: [
    "groupSafety.accidents",
    "groupSafety.analyses",
    "groupSafety.classifications",
    "modules.validation",
    "modules.communications",
    "modules.actions",
    "shell.menu",
    "dashboard.record",
    "dashboard.distribution",
    "dashboard.rootCauseTotal",
    "dashboard.globalScope",
    "dashboard.points",
    "dashboard.total",
    "dashboard.actionsRanking",
    "dashboard.kpiAttention",
    "dashboard.kpiUnitActions",
    "dashboard.kpiUnitCauses",
    "competences.assessmentMethodObservation",
    "competences.profileIdentificationTitle",
    "competences.profileDocumentsTitle",
    "competences.requirementStatusActive",
    "competences.requirementStatusInactive",
    "competences.requirementColumnActions",
    "competences.actionDescriptionLabel",
    "competences.actionCategoryCorrective",
    "competences.typeColumnCode",
    "competences.typeColumnActions",
    "competences.typeFieldCode",
  ],
};

function leaves(value: unknown, prefix = ""): Array<[string, unknown]> {
  if (typeof value === "function") {
    // Message builders: compare their output for sample arguments.
    return [[prefix, (value as (...args: unknown[]) => unknown)(...Array.from({ length: value.length }, () => 2))]];
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key));
  }
  return [[prefix, value]];
}

const placeholders = (value: unknown) => (typeof value === "string" ? (value.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort() : []);

describe("UI dictionary coverage", () => {
  const english = leaves(getUiDictionary("en")).filter(([key]) => !key.startsWith("fireEquipment."));

  it.each(["it", "pl", "de", "ro", "fr"])("has no English fallback in %s outside the allowed identical terms", (locale) => {
    const allowed = new Set([...IDENTICAL_BY_DESIGN.shared, ...IDENTICAL_BY_DESIGN[locale]]);
    const translated = new Map(leaves(getUiDictionary(locale)));
    const untranslated = english.filter(([key, value]) => translated.get(key) === value && !allowed.has(key)).map(([key]) => key);

    expect(untranslated).toEqual([]);
  });

  it.each(["pt", "it", "pl", "de", "ro", "fr"])("keeps the English placeholders in %s", (locale) => {
    const translated = new Map(leaves(getUiDictionary(locale)));
    const mismatched = english
      .filter(([key, value]) => JSON.stringify(placeholders(value)) !== JSON.stringify(placeholders(translated.get(key))))
      .map(([key]) => key);

    expect(mismatched).toEqual([]);
  });
});

// Words that are genuinely the same as English in a language, plus acronyms and module names.
const SAME_WORDS: Record<string, string[]> = {
  shared: ["S-EWO", "SMAT", "SIF", "PSIF", "SIF / PSIF", "PDF", "Excel", "SA", "SC", "UA", "UC", "N6 — HR", "Layout {index}"],
  pt: ["Backup", "Auditor", "Local", "Manual", "Fatal", "N4 — Supervisor", "N5 — Operator", "Supervisor", "Email", "Workstations"],
  it: ["Backup", "Auditor", "Area", "No", "Follow-up", "N4 — Supervisor", "Supervisor", "Email"],
  pl: ["Status", "N5 — Operator"],
  de: ["Backup", "Status", "Version", "Auditor", "Code", "Detail", "Audits"],
  ro: ["Backup", "Auditor", "Accident", "N5 — Operator"],
  fr: [
    "Version", "Communications", "Communication", "Actions", "Action", "Production", "Messages", "Date", "Notes",
    "Description", "Corrective", "Local", "Photos / documents", "Photos", "Source", "Audits", "Type", "Validation",
    "Classification", "Accident", "Code", "Nature", "Question", "Cause", "inactive", "Module",
  ],
};

const MODULE_DICTIONARIES: Record<string, (locale: string) => unknown> = {
  actionSuggestions: getActionSuggestionsUi,
  actions: getLocalizedActionsUi,
  alerts: getAlertsUi,
  backup: getBackupUi,
  communication: getLocalizedCommunicationUi,
  kpiImport: getKpiImportUi,
  masterData: getLocalizedN0MasterDataUi,
  sewo: async (locale) => {
    const { ui } = await getLocalizedSewoUi(locale);
    const strings: Record<string, unknown> = { ...ui };
    delete strings.locale;
    return strings;
  },
  smat: getSmatUi,
  training: getTrainingUi,
  userMenu: getUserMenuUi,
};

describe("module dictionary coverage", () => {
  it.each(Object.keys(MODULE_DICTIONARIES))("translates %s statically in every language", async (name) => {
    const english = leaves(await MODULE_DICTIONARIES[name]("en"));
    const problems: string[] = [];

    for (const locale of ["pt", "it", "pl", "de", "ro", "fr"]) {
      const allowed = new Set([...SAME_WORDS.shared, ...SAME_WORDS[locale]]);
      const translated = new Map(leaves(await MODULE_DICTIONARIES[name](locale)));
      for (const [key, value] of english) {
        const current = translated.get(key);
        if (current === value && !allowed.has(String(value))) problems.push(`${locale} ${key}: still English`);
        if (JSON.stringify(placeholders(value)) !== JSON.stringify(placeholders(current))) problems.push(`${locale} ${key}: placeholders differ`);
      }
    }

    expect(problems).toEqual([]);
  });
});
