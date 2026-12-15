// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IncidentKnowledgeWorkspace } from "@/components/feature/incident-knowledge-workspace";

const record = {
  incidentCode: "S-EWO-05", incidentDate: "2026-03-12T00:00:00.000Z", department: "Produção", workstation: "Posto transformação",
  equipment: null, shift: null, operationType: null, occurrenceDescription: "Quase acidente na passadeira azul.",
  occurrenceMechanism: "Porta aberta contra o trabalhador.", injuryType: null, bodyPart: null, consequence: null,
  immediateCorrectiveAction: null, lessonsLearned: null, previousRelatedOccurrences: null, sifPsifClassification: "NO_PSIF",
  extractionConfidence: null,
  causes: [{ id: "cause-1", originalCauseCode: "6.5", originalCauseLabel: "Falha de sinalização", originalTaxonomyVersion: "", normalizedCauseCode: "", normalizedCategory: null, description: "Sem sinalização.", assessmentStatus: "CONFIRMED", sourcePage: null, sourceSection: "" }],
  actions: [{ id: "action-1", description: "Instalar sinalização.", actionType: "Engenharia", responsible: "", plannedClosureDate: null, actualClosureDate: null, status: "PLANNED", sourcePage: null, sourceSection: "" }],
  evidences: [],
};
const translation = {
  locale: "en",
  incidentType: "Near miss",
  record: {
    department: "Production", workstation: "Transformer station", equipment: null, shift: null, operationType: null,
    occurrenceDescription: "Near miss on the blue walkway.", occurrenceMechanism: "Door opened against the worker.",
    injuryType: null, bodyPart: null, consequence: null, immediateCorrectiveAction: null, lessonsLearned: null, previousRelatedOccurrences: null,
  },
  causes: [{ originalCauseLabel: "Signage failure", normalizedCategory: null, description: "No signage." }],
  actions: [{ description: "Install signage.", actionType: "Engineering" }],
};

function mockApi(document: Record<string, unknown>, sentTranslation: typeof translation | null) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.includes("/incident-knowledge/doc-1")
      ? { ok: true, data: { document, canManage: false, translation: sentTranslation } }
      : { ok: true, data: { documents: [{ ...document, plantCode: undefined }], nextSkip: 1, hasMore: false } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }));
}

function detail(reviewStatus: string) {
  return {
    id: "doc-1", sourceType: "SEWO", sourceReference: "S-EWO-05", originalFilename: null, incidentDate: "2026-03-12T00:00:00.000Z",
    incidentType: "Quase acidente", extractionStatus: reviewStatus === "APPROVED" ? "INDEXED" : "PENDING_REVIEW", reviewStatus,
    documentVersion: 1, lastError: null, reviewComment: null, createdAt: "2026-03-13T00:00:00.000Z", reviewedAt: null, record,
  };
}

function renderWorkspace(canManage: boolean, locale = "en") {
  render(createElement(IncidentKnowledgeWorkspace, {
    plants: [{ code: "pl02", name: "Plant 2" }], storagePlantCode: "pl02", locale, canManage, canViewOriginal: false,
    initialDocumentId: "doc-1", initialDocumentPlantCode: "pl02",
  }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("incident knowledge workspace translation", () => {
  it("shows an approved document in the viewer's language and can switch to the original", async () => {
    mockApi(detail("APPROVED"), translation);
    renderWorkspace(false);

    expect(await screen.findByDisplayValue("Door opened against the worker.")).toBeTruthy();
    expect(screen.getByDisplayValue("Near miss")).toBeTruthy();
    expect(screen.getByDisplayValue("Signage failure")).toBeTruthy();
    expect(screen.getByDisplayValue("Install signage.")).toBeTruthy();
    // Codes are never translated.
    expect(screen.getByDisplayValue("S-EWO-05")).toBeTruthy();
    expect(screen.getByDisplayValue("NO_PSIF")).toBeTruthy();
    expect(screen.getByText("Values automatically translated into your language.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show original" }));

    expect(screen.getByDisplayValue("Porta aberta contra o trabalhador.")).toBeTruthy();
    expect(screen.getByDisplayValue("Quase acidente")).toBeTruthy();
    expect(screen.getByDisplayValue("Falha de sinalização")).toBeTruthy();
    expect(screen.getByText("Values shown in the original language.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show translation" })).toBeTruthy();
  });

  it("shows the stored text without a toggle when no translation is sent", async () => {
    mockApi(detail("APPROVED"), null);
    renderWorkspace(false);

    expect(await screen.findByDisplayValue("Porta aberta contra o trabalhador.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show original" })).toBeNull();
  });

  it("keeps the original in the editable form of a document under review", async () => {
    // Even if a translation arrived, the reviewer edits and saves the stored text.
    mockApi(detail("PENDING"), translation);
    renderWorkspace(true);

    const mechanism = await screen.findByDisplayValue("Porta aberta contra o trabalhador.");
    expect((mechanism as HTMLTextAreaElement).disabled).toBe(false);
    expect(screen.queryByDisplayValue("Door opened against the worker.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show original" })).toBeNull();
  });

  it("labels the document list search button with the action, not the field's placeholder", async () => {
    mockApi(detail("APPROVED"), null);
    renderWorkspace(false, "pl");

    const input = await screen.findByPlaceholderText("Szukaj kodu lub nazwy pliku");
    expect(within(input.parentElement as HTMLElement).getByRole("button", { name: "Szukaj" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Szukaj kodu lub nazwy pliku" })).toBeNull();
  });
});
