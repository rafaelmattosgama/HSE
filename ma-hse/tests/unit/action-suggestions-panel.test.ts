// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionSuggestionsPanel } from "@/components/feature/action-suggestions-panel";

const SEWO_ID = "33333333-3333-4333-8333-333333333333";
const OWNER = "22222222-2222-4222-8222-222222222222";
const pending = {
  id: "sug-1", title: "Install guard", description: "Fit a fixed guard on the feeding area.", category: "CORRECTIVE",
  rationale: "Worked in Plant 2.", score: 0.6, status: "PENDING", decisionReason: null, createdActionId: null,
  createdAt: "2026-11-22T10:00:00.000Z",
  sources: [{ sourceCode: "S-9", sourcePlantName: "Plant 2", measureText: "Install a fixed guard", similarity: 0.8, matchedCause: true }],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("ActionSuggestionsPanel", () => {
  it("lists pending suggestions with their sources and accepts one", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ ok: true, data: [pending] }))
      .mockResolvedValueOnce(json({ ok: true, data: { status: "ACCEPTED", createdActionId: "action-9" } }))
      .mockResolvedValueOnce(json({ ok: true, data: [{ ...pending, status: "ACCEPTED", createdActionId: "action-9" }] }));

    render(createElement(ActionSuggestionsPanel, {
      plantCode: "pl01", target: { sewoId: SEWO_ID }, owners: [{ id: OWNER, name: "Ana Silva" }], locale: "en",
    }));

    expect(await screen.findByText("Install guard")).toBeTruthy();
    expect(screen.getByText(/Plant 2 · S-9/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    fireEvent.change(screen.getByLabelText("Owner"), { target: { value: OWNER } });
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: "Create action" }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    const [url, init] = vi.mocked(fetch).mock.calls[1];
    expect(url).toBe("/api/plants/pl01/action-suggestions/sug-1/decision");
    expect(JSON.parse(String(init?.body))).toMatchObject({ decision: "ACCEPT", ownerUserId: OWNER, dueDate: "2026-12-31", priority: "MEDIUM" });
    expect(await screen.findByRole("link", { name: "Open action" })).toBeTruthy();
  });

  it("labels applied-measure sources with their status", async () => {
    const applied = { ...pending, sources: [{ sourceCode: "AC-7", sourcePlantName: "Plant 3", measureText: "Add a light curtain", similarity: 0.6, matchedCause: false, appliedStatus: "CLOSED" }] };
    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: [applied] }));
    render(createElement(ActionSuggestionsPanel, { plantCode: "pl01", target: { sewoId: SEWO_ID }, owners: [], locale: "en" }));
    expect(await screen.findByText(/Applied measure \(closed\) · Plant 3 · AC-7/)).toBeTruthy();
    cleanup();

    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: [applied] }));
    render(createElement(ActionSuggestionsPanel, { plantCode: "pl01", target: { sewoId: SEWO_ID }, owners: [], locale: "pt" }));
    expect(await screen.findByText(/Medida aplicada \(fechada\) · Plant 3 · AC-7/)).toBeTruthy();
  });

  it("shows the notice when there are no similar cases", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ ok: true, data: [] }))
      .mockResolvedValueOnce(json({ ok: true, data: { suggestions: [], notice: "NO_SIMILAR_CASES" } }));

    render(createElement(ActionSuggestionsPanel, { plantCode: "pl01", target: { sewoId: SEWO_ID }, owners: [], locale: "en" }));
    fireEvent.click(await screen.findByRole("button", { name: "Generate suggestions" }));

    expect(await screen.findByText("There are no similar cases in the knowledge base to propose measures from.")).toBeTruthy();
  });

  it("requires a reason to reject", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: [pending] }));
    render(createElement(ActionSuggestionsPanel, { plantCode: "pl01", target: { sewoId: SEWO_ID }, owners: [], locale: "en" }));

    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    expect((screen.getByRole("button", { name: "Confirm rejection" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason for rejection"), { target: { value: "Already done" } });
    expect((screen.getByRole("button", { name: "Confirm rejection" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
