// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const translateForViewer = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/viewer-translation-service", () => ({ translateForViewer }));

import { buildMachineTranslation } from "@/lib/services/machine-translation";
import { MachineTranslationPanel } from "@/components/feature/machine-translation-panel";

beforeEach(() => translateForViewer.mockReset());
afterEach(cleanup);

describe("buildMachineTranslation", () => {
  it("returns only the fields whose translation differs from the original", async () => {
    translateForViewer.mockResolvedValue(["Perdita di olio vicino alla pressa", "", "Pulire la zona"]);

    const items = await buildMachineTranslation("it", [
      { label: "Descrizione", text: "Derrame de óleo junto à prensa" },
      { label: "Vuoto", text: "  " },
      { label: "Azione", text: "Pulire la zona" },
    ]);

    expect(translateForViewer).toHaveBeenCalledWith("it", ["Derrame de óleo junto à prensa", "", "Pulire la zona"]);
    expect(items).toEqual([{ label: "Descrizione", text: "Perdita di olio vicino alla pressa" }]);
  });

  it("returns nothing when the provider falls back to the original text", async () => {
    translateForViewer.mockImplementation(async (_locale: string, texts: string[]) => texts);

    await expect(buildMachineTranslation("it", [{ label: "Descrizione", text: "Derrame de óleo" }])).resolves.toEqual([]);
  });

  it("skips the provider when every field is empty", async () => {
    await expect(buildMachineTranslation("it", [{ label: "Descrizione", text: null }])).resolves.toEqual([]);
    expect(translateForViewer).not.toHaveBeenCalled();
  });
});

describe("MachineTranslationPanel", () => {
  it("shows the translated fields read-only, outside the DOM translator", () => {
    render(createElement(MachineTranslationPanel, { items: [{ label: "Description", text: "Oil spill near the press" }], locale: "en" }));

    const panel = screen.getByTestId("machine-translation");
    expect(panel.hasAttribute("data-no-translate")).toBe(true);
    expect(screen.getByText("Machine translation")).toBeTruthy();
    expect(screen.getByText("Oil spill near the press")).toBeTruthy();
    expect(panel.querySelector("input, textarea")).toBeNull();
  });

  it("titles the panel in the viewer's language", () => {
    render(createElement(MachineTranslationPanel, { items: [{ label: "Opis", text: "Wyciek oleju" }], locale: "pl" }));
    expect(screen.getByText("Tłumaczenie maszynowe")).toBeTruthy();
    expect(screen.queryByText("Machine translation")).toBeNull();
  });

  it("renders nothing without translated fields", () => {
    const { container } = render(createElement(MachineTranslationPanel, { items: [], locale: "pt" }));
    expect(container.innerHTML).toBe("");
  });
});
