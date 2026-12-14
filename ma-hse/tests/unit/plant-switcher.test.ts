// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/app/admin-plant/admin",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { PlantSwitcher } from "@/components/layout/plant-switcher";
import { getUiDictionary } from "@/lib/ui-language";

const plants = [
  { code: "admin-plant", name: "Lisbon Assembly and Stamping Plant" },
  { code: "porto", name: "Porto" },
];

describe("PlantSwitcher", () => {
  afterEach(() => cleanup());

  it("uses the translated labels instead of fixed Portuguese text", () => {
    render(createElement(PlantSwitcher, { currentPlant: "admin-plant", plants, allowAllPlants: true, labels: getUiDictionary("en").shell }));

    expect(screen.getByText("Selected plant")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Select plant" })).toBeTruthy();
    expect(screen.getByText("Admin requires a specific plant.")).toBeTruthy();
    expect(screen.queryByText("Planta selecionada")).toBeNull();
  });

  it("shows the whole plant name, wrapped rather than cut", () => {
    render(createElement(PlantSwitcher, { currentPlant: "admin-plant", plants, allowAllPlants: true, labels: getUiDictionary("en").shell }));

    const fullLabel = "ADMIN-PLANT - Lisbon Assembly and Stamping Plant";
    const caption = screen.getByText(fullLabel, { selector: "p" });
    expect(caption.className).not.toContain("truncate");
    expect(screen.getByRole("combobox", { name: "Select plant" }).getAttribute("title")).toBe(fullLabel);
  });
});
