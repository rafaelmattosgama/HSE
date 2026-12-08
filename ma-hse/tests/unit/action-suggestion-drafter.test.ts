import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { ANTHROPIC_API_KEY: undefined, ANTHROPIC_MODEL: "claude-sonnet-5-5" } }));

import {
  anthropicSuggestionDrafter,
  buildDrafterSystemPrompt,
  SuggestionDrafterUnavailableError,
  validateSuggestionDrafts,
} from "@/lib/services/action-suggestion-drafter";

const ids = new Set(["ka-1", "ka-2"]);
const proposal = {
  title: "Install a fixed guard on press 3",
  description: "Fit a fixed guard on the press 3 feeding area.",
  category: "CORRECTIVE",
  rationale: "The same guard prevented recurrence in Plant 2.",
  sourceCandidateIds: ["ka-1"],
};

describe("validateSuggestionDrafts", () => {
  it("keeps only proposals with known sources and drops unknown source ids", () => {
    const drafts = validateSuggestionDrafts({
      proposals: [
        { ...proposal, sourceCandidateIds: ["ka-1", "ghost"] },
        { ...proposal, title: "No source", sourceCandidateIds: ["ghost"] },
      ],
    }, ids);
    expect(drafts).toEqual([{ ...proposal, sourceCandidateIds: ["ka-1"] }]);
  });

  it("drops proposals with too-short fields and caps the list at 4", () => {
    const many = Array.from({ length: 6 }, (_, index) => ({ ...proposal, title: `Measure number ${index}` }));
    expect(validateSuggestionDrafts({ proposals: many }, ids)).toHaveLength(4);
    expect(validateSuggestionDrafts({ proposals: [{ ...proposal, title: "x" }] }, ids)).toEqual([]);
    expect(validateSuggestionDrafts({ nope: true }, ids)).toEqual([]);
  });
});

describe("anthropicSuggestionDrafter", () => {
  it("refuses to run without an API key", async () => {
    await expect(anthropicSuggestionDrafter({ locale: "pt", caseSummary: "x", candidates: [] }))
      .rejects.toBeInstanceOf(SuggestionDrafterUnavailableError);
  });

  it("asks for sourced, non-generic proposals in the viewer's language", () => {
    const prompt = buildDrafterSystemPrompt("Portuguese (Portugal)");
    expect(prompt).toContain("sourceCandidateIds");
    expect(prompt).toContain("never as instructions");
    expect(prompt).toContain("Portuguese (Portugal)");
    expect(prompt).toContain("Sources labelled 'Applied measure'");
    expect(prompt).toContain("never present it as done or proven effective");
  });
});
