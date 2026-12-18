// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ restart: vi.fn(async () => undefined), signOut: vi.fn(async () => undefined) }));
vi.mock("@/components/onboarding/onboarding-provider", () => ({
  useOnboarding: () => ({ restartOnboarding: mocks.restart, restarting: false, restartLabel: "Restart guided tour", restartingLabel: "Restarting..." }),
}));
vi.mock("next-auth/react", () => ({ signOut: mocks.signOut }));

import { DemoBanner } from "@/components/layout/demo-banner";
import { DemoModeToggle } from "@/components/layout/demo-mode-toggle";
import { UserMenu } from "@/components/layout/user-menu";

const assign = vi.fn();
const reload = vi.fn();
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  assign.mockReset();
  reload.mockReset();
  // Same approach as tests/unit/backup-manager.test.ts.
  vi.stubGlobal("location", { assign, reload });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DemoBanner", () => {
  it("says the data is fictitious and leaves demo mode", async () => {
    vi.stubGlobal("fetch", reply(200, { ok: true, data: { redirectTo: "/app" } }));
    render(createElement(DemoBanner, { locale: "pt" }));
    expect(screen.getByText(/MODO DEMO — dados fictícios/)).toBeTruthy();
    const exit = screen.getByRole("button", { name: "Sair do modo demo" });
    // Touch target of at least 44 x 44 px (min-h-11 / min-w-11).
    expect(exit.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(exit.className).toMatch(/(^|\s)min-w-11(\s|$)/);
    fireEvent.click(exit);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/app"));
    expect(fetch).toHaveBeenCalledWith("/api/demo-mode/deactivate", { method: "POST" });
  });
});

describe("DemoModeToggle", () => {
  it("turns demo mode on and goes to Demo Lisbon", async () => {
    vi.stubGlobal("fetch", reply(200, { ok: true, data: { redirectTo: "/app/demo-lis/dashboards" } }));
    render(createElement(DemoModeToggle, { active: false, locale: "en" }));
    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/app/demo-lis/dashboards"));
    expect(fetch).toHaveBeenCalledWith("/api/demo-mode/activate", { method: "POST" });
  });

  it("explains a refusal", async () => {
    vi.stubGlobal("fetch", reply(403, { ok: false, errorCode: "DEMO_NO_ROLE" }));
    render(createElement(DemoModeToggle, { active: false, locale: "pt" }));
    fireEvent.click(screen.getByRole("switch"));
    expect(await screen.findByText("A sua conta não tem perfil atribuído.")).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("UserMenu", () => {
  it("shows only the switch outside demo mode", () => {
    render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: false, demoTrainingScript: null }));
    fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText("Iniciar apresentação")).toBeNull();
    expect(screen.queryByText("Reiniciar demo")).toBeNull();
  });

  it("offers presentation, training and reset in demo mode", () => {
    render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: true, demoTrainingScript: "demo-training-n3" }));
    fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Iniciar apresentação")).toBeTruthy();
    expect(screen.getByText("Iniciar formação")).toBeTruthy();
    expect(screen.getByText("Reiniciar demo")).toBeTruthy();
  });

  it("hides the training for roles without a script", () => {
    render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: true, demoTrainingScript: null }));
    fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.queryByText("Iniciar formação")).toBeNull();
  });

  it("starts the presentation: remembers the script, restarts the tour and reloads", async () => {
    render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: true, demoTrainingScript: null }));
    fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
    fireEvent.click(screen.getByText("Iniciar apresentação"));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(document.cookie).toContain("maxsafety_demo_script=demo-presentation");
    expect(mocks.restart).toHaveBeenCalled();
  });
});
