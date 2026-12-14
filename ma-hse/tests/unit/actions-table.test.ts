// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionsTable } from "@/components/feature/actions-table";

function action(index: number) {
  return {
    id: `action-${index}`,
    plantCode: "pt11",
    sequenceNumber: index,
    title: `Action ${String(index).padStart(3, "0")}`,
    description: "Description",
    priority: "MEDIUM",
    status: index <= 52 ? "OPEN" : "CLOSED",
    ownerUserId: "owner-1",
    ownerName: "Ana",
    dueDate: "2026-06-01",
    closedDate: null,
    local: "Line 1",
    sourceLabel: "Manual",
    sourceHref: null,
    manualOrigin: "-",
    communicationId: null,
    communicationCode: null,
    sewoId: null,
    sewoCode: null,
    smatAuditId: null,
    smatCode: null,
  };
}

describe("ActionsTable", () => {
  beforeEach(() => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["export"]),
      headers: new Headers(),
    }));
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:export"),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows 50 actions per page while the count and export cover every filtered action", async () => {
    const actions = Array.from({ length: 60 }, (_, index) => action(index + 1));
    const bodyRows = () => document.querySelectorAll("tbody tr");

    render(createElement(ActionsTable, { plant: "pt11", actions }));

    expect(screen.getByText("60 action(s) shown. 52 open action(s).")).toBeTruthy();
    expect(bodyRows()).toHaveLength(50);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText("Action 060")).toBeTruthy();

    // A filter change starts again at the first page.
    fireEvent.change(screen.getByDisplayValue("All statuses"), { target: { value: "OPEN" } });
    expect(screen.getByText("52 action(s) shown. 52 open action(s).")).toBeTruthy();
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    expect(screen.getByText("Action 001")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Export Excel" }));
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    const [, request] = vi.mocked(fetch).mock.calls[0];
    expect(JSON.parse(String((request as RequestInit).body)).rows).toHaveLength(52);
  });

  it("shows no page navigation for a short list", () => {
    render(createElement(ActionsTable, { plant: "pt11", actions: [action(1), action(2)] }));

    expect(document.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
