// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddCompetenceWorkerModal } from "@/components/feature/add-competence-worker-modal";
import type { CompetencesUiDictionary } from "@/lib/ui-language";

// Every label renders as its own key.
const labels = new Proxy({}, { get: (_target, key) => String(key) }) as CompetencesUiDictionary;

function renderModal(onClose = vi.fn()) {
  render(createElement(AddCompetenceWorkerModal, {
    plant: "maap",
    labels,
    employees: [{ id: "e1", employeeNo: "001", name: "Ana Silva", dept: null }],
    areas: [{ id: "a1", name: "Montagem" }],
    enrolledEmployeeIds: new Set<string>(),
    onClose,
    onEnrolled: vi.fn(),
  }));
  return onClose;
}

describe("AddCompetenceWorkerModal dialog", () => {
  afterEach(cleanup);

  it("is a named dialog that opens on the search field", () => {
    renderModal();

    const dialog = screen.getByRole("dialog", { name: "addWorkerModalTitle" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "employeeSearchPlaceholder" }));
  });

  it("closes with Escape like the cancel button", () => {
    const onClose = renderModal();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledOnce();
  });
});
