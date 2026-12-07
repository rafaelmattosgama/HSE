import { describe, expect, it } from "vitest";
import { getPyramidLevel } from "@/lib/services/sewo-export";

describe("S-EWO pyramid level", () => {
  it("maps accident classification to levels and unclassified accident to first aid", () => {
    expect(getPyramidLevel({ communicationType: "ACCIDENT", classification: "FATAL" })).toBe(1);
    expect(getPyramidLevel({ communicationType: "ACCIDENT", classification: "MINOR", isFatal: true })).toBe(1);
    expect(getPyramidLevel({ communicationType: "ACCIDENT", classification: "SERIOUS" })).toBe(2);
    expect(getPyramidLevel({ communicationType: "ACCIDENT", classification: "MINOR" })).toBe(3);
    expect(getPyramidLevel({ communicationType: "ACCIDENT", classification: null, isFatal: false })).toBe(4);
    expect(getPyramidLevel({ communicationType: "FIRST_AID" })).toBe(4);
  });
});
