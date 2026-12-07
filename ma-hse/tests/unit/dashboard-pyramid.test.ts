import { describe, expect, it } from "vitest";
import { getDashboardPyramidLevel, getEffectiveInjuryCategory, isAccidentWithLeave, isFirstAidEquivalent } from "@/lib/dashboard-pyramid";

describe("effective injury category", () => {
  it("accident without classification counts as first aid", () => {
    expect(getEffectiveInjuryCategory({ type: "ACCIDENT", classification: null })).toBe("FIRST_AID");
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: null })).toBe("firstAid");
    expect(isAccidentWithLeave({ type: "ACCIDENT", classification: null })).toBe(false);
    expect(isFirstAidEquivalent({ type: "ACCIDENT", classification: null })).toBe(true);
  });
  it("classified accidents stay accidents", () => {
    for (const classification of ["MINOR", "SERIOUS", "FATAL"]) {
      expect(getEffectiveInjuryCategory({ type: "ACCIDENT", classification })).toBe("ACCIDENT");
    }
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: "MINOR" })).toBe("minorInjury");
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: "SERIOUS" })).toBe("seriousInjury");
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: "FATAL" })).toBe("fatal");
  });
  it("first aid and other types", () => {
    expect(getEffectiveInjuryCategory({ type: "FIRST_AID", classification: null })).toBe("FIRST_AID");
    expect(getEffectiveInjuryCategory({ type: "NEAR_MISS", classification: null })).toBeNull();
  });
});
