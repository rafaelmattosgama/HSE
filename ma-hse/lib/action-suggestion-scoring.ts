import type { ActionStatus } from "@prisma/client";

export const APPLIED_MEASURE_STATUS_WEIGHT = { CLOSED: 1, ONGOING: 0.8 } as const;
export const SUGGESTION_WEIGHTS = { similarity: 0.45, causeMatch: 0.2, effectiveness: 0.25, adoption: 0.1 } as const;
export const NEUTRAL_RATE = 0.5;

/** Laplace-smoothed rate: a measure without history is neutral (0.5). */
export function smoothedRate(successes: number, total: number) {
  return (successes + 1) / (total + 2);
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

export function scoreCandidate(input: { similarity: number; causeMatch: boolean; effectiveness?: number; adoption?: number }) {
  const score =
    SUGGESTION_WEIGHTS.similarity * clamp01(input.similarity)
    + SUGGESTION_WEIGHTS.causeMatch * (input.causeMatch ? 1 : 0)
    + SUGGESTION_WEIGHTS.effectiveness * clamp01(input.effectiveness ?? NEUTRAL_RATE)
    + SUGGESTION_WEIGHTS.adoption * clamp01(input.adoption ?? NEUTRAL_RATE);
  return Number(score.toFixed(4));
}

export function normalizeMeasureText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type MeasureCandidate = {
  id: string;               // IncidentKnowledgeAction.id for KB measures, or "applied-<Action.id>" for applied measures
  recordId: string | null;  // IncidentKnowledgeRecord.id; null for applied measures
  measure: string;          // sanitized measure text
  actionType: string | null;
  sourcePlantId: string;
  sourcePlantName: string;  // "" for historical PDF reports
  sourceCode: string | null;
  similarity: number;       // 0-1 (0 when found only by cause)
  matchedCauseCode: string | null;
  score: number;
  sourceActionId?: string | null;
  sourceActionStatus?: ActionStatus | null;
};

export function rankMeasureCandidates(candidates: MeasureCandidate[], limit: number) {
  const best = new Map<string, MeasureCandidate>();
  for (const entry of candidates) {
    const key = normalizeMeasureText(entry.measure);
    if (!key) continue;
    const current = best.get(key);
    if (!current || entry.score > current.score) best.set(key, entry);
  }
  return [...best.values()].sort((left, right) => right.score - left.score).slice(0, limit);
}
