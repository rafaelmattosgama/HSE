import { RoleCode } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { canUseActionSuggestions } from "@/lib/action-suggestion-access";
import { APPLIED_MEASURE_STATUS_WEIGHT, normalizeMeasureText, rankMeasureCandidates, scoreCandidate, smoothedRate, type MeasureCandidate } from "@/lib/action-suggestion-scoring";

function candidate(overrides: Partial<MeasureCandidate>): MeasureCandidate {
  return {
    id: "a", recordId: "r", measure: "Install a fixed guard", actionType: "CORRECTIVE", sourcePlantId: "p2",
    sourcePlantName: "Plant 2", sourceCode: "S-1", similarity: 0.5, matchedCauseCode: null, score: 0,
    ...overrides,
  };
}

describe("action suggestion scoring", () => {
  it("smooths rates so a measure without history is neutral", () => {
    expect(smoothedRate(0, 0)).toBe(0.5);
    expect(smoothedRate(3, 3)).toBe(0.8);
    expect(smoothedRate(0, 2)).toBe(0.25);
  });

  it("applies the spec weights with neutral effectiveness and adoption", () => {
    expect(scoreCandidate({ similarity: 1, causeMatch: true })).toBeCloseTo(1 * 0.45 + 0.2 + 0.25 * 0.5 + 0.1 * 0.5, 4);
    expect(scoreCandidate({ similarity: 0, causeMatch: false })).toBe(0.175);
    expect(scoreCandidate({ similarity: 2, causeMatch: false, effectiveness: -1 })).toBeCloseTo(0.45 + 0.05, 4);
  });

  it("weights applied measures by status", () => {
    expect(APPLIED_MEASURE_STATUS_WEIGHT).toEqual({ CLOSED: 1, ONGOING: 0.8 });
  });

  it("normalizes measure text for duplicate detection", () => {
    expect(normalizeMeasureText("  Instalar PROTEÇÃO fixa! ")).toBe("instalar protecao fixa");
  });

  it("ranks by score, removes duplicate measures and limits the result", () => {
    const ranked = rankMeasureCandidates([
      candidate({ id: "low", measure: "Install a fixed guard", score: 0.3 }),
      candidate({ id: "high", measure: "install a FIXED guard.", score: 0.6 }),
      candidate({ id: "other", measure: "Mark the walkway", score: 0.4 }),
      candidate({ id: "third", measure: "Add a checklist", score: 0.1 }),
    ], 2);
    expect(ranked.map((entry) => entry.id)).toEqual(["high", "other"]);
  });
});

describe("action suggestion access", () => {
  it("allows N1–N4 on the plant and denies N5 and N6", () => {
    expect(canUseActionSuggestions([{ plantCode: "pl01", role: RoleCode.N3_SAFETY }], "pl01")).toBe(true);
    expect(canUseActionSuggestions([{ plantCode: null, role: RoleCode.N1_CORPORATE }], "pl01")).toBe(true);
    expect(canUseActionSuggestions([{ plantCode: "pl02", role: RoleCode.N3_SAFETY }], "pl01")).toBe(false);
    expect(canUseActionSuggestions([{ plantCode: "pl01", role: RoleCode.N5_OPERATOR }], "pl01")).toBe(false);
    expect(canUseActionSuggestions([{ plantCode: "pl01", role: RoleCode.N6_HR }], "pl01")).toBe(false);
  });
});
