import type { DashboardUiDictionary } from "@/lib/ui-language";

// Client components receive only the dashboard labels they render. The server
// picks them from the UI dictionary, so the dictionary itself never reaches the
// client bundle. This module must stay free of value imports from ui-language.

export function pickLabels<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  const picked = {} as Pick<T, K>;
  for (const key of keys) picked[key] = source[key];
  return picked;
}

export const SAFETY_PYRAMID_LABEL_KEYS = [
  "help",
  "kpiNotApplicable",
  "pyramidClassificationRule",
  "pyramidDepartmentPreviewHint",
  "pyramidEmptyState",
  "pyramidFatal",
  "pyramidFirstAid",
  "pyramidHierarchyNote",
  "pyramidMinorInjury",
  "pyramidNearMiss",
  "pyramidSeriousInjury",
  "pyramidUnsafeAct",
  "pyramidUnsafeCondition",
  "samePeriodLastYearShort",
  "showMore",
] as const satisfies readonly (keyof DashboardUiDictionary)[];

export type SafetyPyramidLabels = Pick<DashboardUiDictionary, (typeof SAFETY_PYRAMID_LABEL_KEYS)[number]>;

export const GROUP_SAFETY_DASHBOARD_LABEL_KEYS = [
  ...SAFETY_PYRAMID_LABEL_KEYS,
  "allMonths",
  "apply",
  "clearDates",
  "communicationPyramid",
  "corporateTitle",
  "currentYear",
  "from",
  "hoursWorked",
  "kpiDaysLost",
  "kpiUnitPlants",
  "month",
  "nearMissTypeTopFive",
  "openActions",
  "plants",
  "to",
  "unsafeActTypeTopFive",
  "year",
] as const satisfies readonly (keyof DashboardUiDictionary)[];

export type GroupSafetyDashboardLabels = Pick<DashboardUiDictionary, (typeof GROUP_SAFETY_DASHBOARD_LABEL_KEYS)[number]>;
