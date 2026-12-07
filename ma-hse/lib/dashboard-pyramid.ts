export type DashboardPyramidLevel = "unsafeAct" | "unsafeCondition" | "nearMiss" | "firstAid" | "minorInjury" | "seriousInjury" | "fatal";

export type PyramidDepartmentPareto = {
  total: number;
  departments: Array<{ id: string; name: string; count: number }>;
};

export function getDashboardPyramidLevel(row: { type: string; classification: string | null }): DashboardPyramidLevel | null {
  switch (row.type) {
    case "UNSAFE_ACT": return "unsafeAct";
    case "UNSAFE_CONDITION": return "unsafeCondition";
    case "NEAR_MISS": return "nearMiss";
    case "FIRST_AID": return "firstAid";
    case "ACCIDENT":
      return row.classification === "MINOR" ? "minorInjury" : row.classification === "SERIOUS" ? "seriousInjury" : row.classification === "FATAL" ? "fatal" : "firstAid";
    default: return null;
  }
}

export type EffectiveInjuryCategory = "ACCIDENT" | "FIRST_AID";

export function getEffectiveInjuryCategory(row: { type: string; classification: string | null }): EffectiveInjuryCategory | null {
  if (row.type === "FIRST_AID") return "FIRST_AID";
  if (row.type === "ACCIDENT") return row.classification ? "ACCIDENT" : "FIRST_AID";
  return null;
}
export const isAccidentWithLeave = (row: { type: string; classification: string | null }) => getEffectiveInjuryCategory(row) === "ACCIDENT";
export const isFirstAidEquivalent = (row: { type: string; classification: string | null }) => getEffectiveInjuryCategory(row) === "FIRST_AID";
