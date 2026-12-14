import { describe, expect, it } from "vitest";
import { toRecordDraft } from "@/components/feature/incident-knowledge-workspace";

describe("incident knowledge record draft", () => {
  it("turns null record fields from the API into empty strings so every input stays controlled", () => {
    const draft = toRecordDraft(
      {
        incidentCode: "SEWO-12",
        incidentDate: null,
        department: null,
        workstation: "Press 3",
        equipment: null,
        shift: null,
        operationType: null,
        occurrenceDescription: "Hand caught",
        occurrenceMechanism: null,
        injuryType: null,
        bodyPart: null,
        consequence: null,
        immediateCorrectiveAction: null,
        lessonsLearned: null,
        previousRelatedOccurrences: null,
        sifPsifClassification: null,
      },
      "2026-03-04T00:00:00.000Z",
    );

    expect(Object.values(draft).every((value) => typeof value === "string")).toBe(true);
    expect(draft).toMatchObject({ incidentCode: "SEWO-12", department: "", workstation: "Press 3", incidentDate: "2026-03-04" });
  });

  it("starts empty when the document has no record yet", () => {
    const draft = toRecordDraft(null, null);
    expect(Object.values(draft).every((value) => value === "")).toBe(true);
  });
});
