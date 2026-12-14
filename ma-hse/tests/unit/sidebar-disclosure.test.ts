// @vitest-environment jsdom

import { createElement, type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

let pathname = "/app/maap/dashboards";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import { SidebarDisclosure } from "@/components/layout/sidebar-disclosure";

const disclosure = (props: ComponentProps<typeof SidebarDisclosure>) => createElement(SidebarDisclosure, props);

function menu() {
  return disclosure({
    label: "Menu",
    summary: "MAAP - Maia",
    children: createElement("nav", null, createElement("a", { href: "/app/maap/actions" }, "Ações")),
  });
}

function renderMenu() {
  return render(menu());
}

function menuContent() {
  return document.getElementById(screen.getByRole("button", { name: /Menu/ }).getAttribute("aria-controls") ?? "");
}

describe("SidebarDisclosure (plant menu on phones)", () => {
  afterEach(() => {
    cleanup();
    pathname = "/app/maap/dashboards";
  });

  it("starts collapsed on phones and always shows the links from md up", () => {
    renderMenu();
    const toggle = screen.getByRole("button", { name: "Menu MAAP - Maia" });

    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.className).toContain("md:hidden");
    expect(menuContent()?.className).toContain("hidden");
    expect(menuContent()?.className).toContain("md:block");
  });

  it("opens and closes with the button, and closes after navigating", () => {
    const view = renderMenu();
    const toggle = screen.getByRole("button", { name: /Menu/ });

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(menuContent()?.className).toMatch(/(^| )block( |$)/);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);
    pathname = "/app/maap/actions";
    view.rerender(menu());
    expect(screen.getByRole("button", { name: /Menu/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("opens when the guided tour highlights one of its links", async () => {
    renderMenu();

    screen.getByRole("link", { name: "Ações" }).classList.add("driver-active-element");

    await waitFor(() => expect(screen.getByRole("button", { name: /Menu/ }).getAttribute("aria-expanded")).toBe("true"));
  });
});
