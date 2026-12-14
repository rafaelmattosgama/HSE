import { CompetenceCellState } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";
import { formatCompetenceCellText } from "@/lib/competence-cell-text";
import { getUiDictionary } from "@/lib/ui-language";

describe("formatCompetenceCellText", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it("shows the stored month of a validity date in the app language, whatever zone the runtime is in", () => {
    // Validity dates are date-only values stored at midnight UTC; New York is still on the previous day.
    process.env.TZ = "America/New_York";
    const labels = getUiDictionary("pl").competences;
    const cell = { state: CompetenceCellState.VALID, validUntil: "2026-05-01T00:00:00.000Z", daysToExpiry: null };

    // Polish writes the month and year with a dot, unlike the runtime default (en-US, "05/2026").
    expect(formatCompetenceCellText(cell, labels, "pl")).toBe(labels.cellValidUntil.replace("{date}", "05.2026"));
  });
});
