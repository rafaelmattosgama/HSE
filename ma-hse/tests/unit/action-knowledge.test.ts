import { describe, expect, it } from "vitest";
import {
  buildActionKnowledgeContent,
  getActionKnowledgeExclusion,
  informativeCharCount,
  type ActionKnowledgeSourceInput,
} from "@/lib/action-knowledge";

const base = { sourceType: "COMMUNICATION", status: "ONGOING", title: "Fixed guard", description: "Install a fixed guard on roller 2" } as const;

describe("getActionKnowledgeExclusion", () => {
  it("accepts communication, SMAT and manual actions that are ongoing or closed", () => {
    for (const sourceType of ["COMMUNICATION", "SMAT", "MANUAL"] as const) {
      for (const status of ["ONGOING", "CLOSED"] as const) {
        expect(getActionKnowledgeExclusion({ ...base, sourceType, status })).toBeNull();
      }
    }
  });

  it("excludes other sources", () => {
    for (const sourceType of ["SEWO", "COMPETENCE", "FIRE_SAFETY_EQUIPMENT"] as const) {
      expect(getActionKnowledgeExclusion({ ...base, sourceType })).toBe("SOURCE");
    }
  });

  it("excludes open actions", () => {
    expect(getActionKnowledgeExclusion({ ...base, status: "OPEN" })).toBe("STATUS");
  });

  it("excludes generic or too short text", () => {
    expect(getActionKnowledgeExclusion({ ...base, title: "Ok", description: "Feito." })).toBe("QUALITY");
    expect(getActionKnowledgeExclusion({ ...base, title: "Done", description: "Ver email" })).toBe("QUALITY");
    expect(getActionKnowledgeExclusion({ ...base, title: "Guard", description: "Roller" })).toBe("QUALITY");
  });
});

describe("informativeCharCount", () => {
  it("counts letters and digits without accents, punctuation or generic words", () => {
    expect(informativeCharCount("Feito. OK, ver email!")).toBe(0);
    expect(informativeCharCount("Colocar proteção")).toBe(15);
  });

  it("puts the boundary at 20 informative characters", () => {
    expect(getActionKnowledgeExclusion({ ...base, title: "abcdefghij", description: "klmnopqrs" })).toBe("QUALITY");
    expect(getActionKnowledgeExclusion({ ...base, title: "abcdefghij", description: "klmnopqrst" })).toBeNull();
  });
});

function input(overrides: Partial<ActionKnowledgeSourceInput>): ActionKnowledgeSourceInput {
  return {
    sourceType: "COMMUNICATION",
    status: "CLOSED",
    title: "Fixed guard",
    description: "Install a fixed guard on roller 2",
    closureComment: "Guard installed and checked",
    manualOrigin: null,
    communication: { type: "NEAR_MISS", description: "Hand close to roller", areaName: "Stamping", workstationName: "Line 2" },
    smat: null,
    ...overrides,
  };
}

describe("buildActionKnowledgeContent", () => {
  it("builds communication context", () => {
    const result = buildActionKnowledgeContent(input({}));
    expect(result.originLabel).toBe("Near miss");
    expect(result.measureText).toBe("Fixed guard. Install a fixed guard on roller 2");
    expect(result.closureText).toBe("Guard installed and checked");
    expect(result.contextText).toBe("Hand close to roller");
    expect(result.areaName).toBe("Stamping");
    expect(result.workstationName).toBe("Line 2");
    expect(result.content).toBe([
      "Measure: Fixed guard. Install a fixed guard on roller 2",
      "Closure: Guard installed and checked",
      "Origin: Near miss",
      "Context: Hand close to roller",
      "Area: Stamping",
      "Workstation: Line 2",
    ].join("\n"));
  });

  it("drops the closure comment while the action is ongoing", () => {
    const result = buildActionKnowledgeContent(input({ status: "ONGOING" }));
    expect(result.closureText).toBeNull();
    expect(result.content).not.toContain("Closure:");
  });

  it("does not repeat a title equal to the description", () => {
    const result = buildActionKnowledgeContent(input({ title: "Install a fixed guard on roller 2" }));
    expect(result.measureText).toBe("Install a fixed guard on roller 2");
  });

  it("builds SMAT context", () => {
    const result = buildActionKnowledgeContent(input({
      sourceType: "SMAT",
      communication: null,
      smat: { areaExamined: "Warehouse", locationExamined: "Dock 3", notes: "Pallets stacked too high" },
    }));
    expect(result.originLabel).toBe("SMAT");
    expect(result.contextText).toBe("Warehouse · Dock 3 · Pallets stacked too high");
    expect(result.areaName).toBe("Warehouse");
    expect(result.workstationName).toBe("Dock 3");
  });

  it("labels manual actions with their origin", () => {
    expect(buildActionKnowledgeContent(input({ sourceType: "MANUAL", communication: null, manualOrigin: "AUDITS" })).originLabel).toBe("Manual – Audits");
    expect(buildActionKnowledgeContent(input({ sourceType: "MANUAL", communication: null, manualOrigin: null })).originLabel).toBe("Manual");
  });

  it("sanitizes personal data in every text field", () => {
    const result = buildActionKnowledgeContent(input({
      description: "Call operator Maria Lopes at maria@example.com",
      closureComment: "Phone +351 912 345 678",
      communication: { type: "NEAR_MISS", description: "worker Joao Silva slipped", areaName: null, workstationName: null },
    }));
    expect(result.content).not.toMatch(/Maria Lopes|maria@example\.com|912 345 678|Joao Silva/);
  });
});
