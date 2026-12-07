// @vitest-environment jsdom

import { createElement, type FunctionComponent, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingProvider } from "@/components/onboarding/onboarding-provider";
import type { OnboardingState, OnboardingUserContext } from "@/components/onboarding/onboarding-types";

const navigationMock = vi.hoisted(() => ({
  push: vi.fn(),
  usePathname: vi.fn(),
  useRouter: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: navigationMock.usePathname,
  useRouter: navigationMock.useRouter,
}));

const PAUSED_KEY = "ehs_demo_tour_paused:demo-presentation";

function onboardingState(currentOnboardingStep: number, status: OnboardingState["status"] = "IN_PROGRESS"): OnboardingState {
  return {
    status,
    onboardingVersion: 1,
    currentVersion: 1,
    onboardingStartedAt: "2026-12-07T10:00:00.000Z",
    onboardingCompletedAt: null,
    currentOnboardingStep,
  };
}

function mockOnboardingApi(initialStep: number) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    let data = onboardingState(initialStep);
    if (path.endsWith("/dismiss")) data = onboardingState(initialStep, "DISMISSED");
    if (path.endsWith("/progress")) data = onboardingState(JSON.parse(String(init?.body)).step);
    return { ok: true, json: async () => ({ ok: true, data }) } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function calledPaths(fetchMock: ReturnType<typeof mockOnboardingApi>) {
  return fetchMock.mock.calls.map(([path]) => path);
}

const demoContext: OnboardingUserContext = {
  role: "N1_CORPORATE",
  plantCode: "demo-lis",
  permissions: [],
  locale: "pt",
  demoScript: "demo-presentation",
};

// Children passed positionally (as JSX would), so the required children prop is made optional for createElement.
const Provider = OnboardingProvider as FunctionComponent<{ userContext: OnboardingUserContext; children?: ReactNode }>;

function renderProvider(userContext: OnboardingUserContext) {
  return render(createElement(Provider, { userContext }, createElement("main", null, "App")));
}

describe("demo guided tour sidebar", () => {
  beforeEach(() => {
    navigationMock.usePathname.mockReturnValue("/app/demo-lis/dashboards");
    navigationMock.useRouter.mockReturnValue({ push: navigationMock.push });
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("pauses the tour from the popover close button instead of dismissing it, then resumes", async () => {
    const fetchMock = mockOnboardingApi(0);
    renderProvider(demoContext);

    fireEvent.click(await screen.findByRole("button", { name: "Pausar visita guiada" }, { timeout: 5000 }));

    const panel = await screen.findByRole("complementary", { name: "Painel da visita guiada" });
    expect(await within(panel).findByRole("button", { name: "Retomar" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem(PAUSED_KEY)).toBe("1");
    expect(calledPaths(fetchMock)).not.toContain("/api/me/onboarding/dismiss");

    fireEvent.click(within(panel).getByRole("button", { name: "Retomar" }));

    expect(await screen.findByRole("button", { name: "Pausar visita guiada" }, { timeout: 5000 })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Pausar" })).toBeTruthy();
    expect(window.localStorage.getItem(PAUSED_KEY)).toBeNull();
  });

  it("stays paused after a reload and keeps the current step on the server", async () => {
    window.localStorage.setItem(PAUSED_KEY, "1");
    const fetchMock = mockOnboardingApi(2);
    renderProvider(demoContext);

    const panel = await screen.findByRole("complementary", { name: "Painel da visita guiada" });
    expect(within(panel).getByRole("button", { name: "Retomar" })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calledPaths(fetchMock)).toEqual(["/api/me/onboarding"]);
  });

  it("resuming goes back to the current step's page when the presenter wandered elsewhere", async () => {
    window.localStorage.setItem(PAUSED_KEY, "1");
    navigationMock.usePathname.mockReturnValue("/app/demo-lis/actions");
    mockOnboardingApi(1);
    renderProvider(demoContext);

    const panel = await screen.findByRole("complementary", { name: "Painel da visita guiada" });
    expect(navigationMock.push).not.toHaveBeenCalled();

    fireEvent.click(within(panel).getByRole("button", { name: "Retomar" }));

    await waitFor(() => expect(navigationMock.push).toHaveBeenCalledWith("/app/demo-lis/dashboards"));
  });

  it("lists localized sections and steps, marks progress and jumps to a clicked step", async () => {
    const fetchMock = mockOnboardingApi(2);
    renderProvider({ ...demoContext, locale: "en" });

    const panel = await screen.findByRole("complementary", { name: "Guided tour panel" });
    const nav = within(panel).getByRole("navigation", { name: "Script sections" });
    expect(within(nav).getByText("Start")).toBeTruthy();
    expect(within(nav).getByText("Communications")).toBeTruthy();

    const current = within(nav).getByRole("button", { name: /Safety pyramid/ });
    expect(current.getAttribute("aria-current")).toBe("step");
    expect(within(nav).getByRole("button", { name: /Plant indicators/ }).textContent).toContain("Visited");
    expect(within(nav).getByRole("button", { name: /Safety reports/ }).getAttribute("aria-current")).toBeNull();

    fireEvent.click(within(nav).getByRole("button", { name: /Safety reports/ }));

    await waitFor(() => {
      const progressCall = fetchMock.mock.calls.find(([path]) => path === "/api/me/onboarding/progress");
      expect(progressCall?.[1]?.body).toBe(JSON.stringify({ step: 3 }));
    });
    await waitFor(() => {
      expect(within(nav).getByRole("button", { name: /Safety reports/ }).getAttribute("aria-current")).toBe("step");
    });
    // The step we came from stays marked as visited.
    expect(within(nav).getByRole("button", { name: /Safety pyramid/ }).textContent).toContain("Visited");
  });

  it("previous and next move one step from the sidebar", async () => {
    const fetchMock = mockOnboardingApi(2);
    renderProvider({ ...demoContext, locale: "en" });

    const panel = await screen.findByRole("complementary", { name: "Guided tour panel" });
    fireEvent.click(within(panel).getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([path, init]) => path === "/api/me/onboarding/progress" && init?.body === JSON.stringify({ step: 3 }))).toBe(true);
    });

    fireEvent.click(within(panel).getByRole("button", { name: "Previous" }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([path, init]) => path === "/api/me/onboarding/progress" && init?.body === JSON.stringify({ step: 2 }))).toBe(true);
    });
  });

  it("ends the tour only after confirmation", async () => {
    window.localStorage.setItem(PAUSED_KEY, "1");
    const fetchMock = mockOnboardingApi(1);
    renderProvider(demoContext);

    const panel = await screen.findByRole("complementary", { name: "Painel da visita guiada" });
    fireEvent.click(within(panel).getByRole("button", { name: "Terminar visita" }));
    expect(calledPaths(fetchMock)).not.toContain("/api/me/onboarding/dismiss");

    fireEvent.click(within(panel).getByRole("button", { name: "Cancelar" }));
    expect(within(panel).queryByRole("button", { name: "Sim, terminar" })).toBeNull();

    fireEvent.click(within(panel).getByRole("button", { name: "Terminar visita" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Sim, terminar" }));

    await waitFor(() => expect(calledPaths(fetchMock)).toContain("/api/me/onboarding/dismiss"));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Painel da visita guiada" })).toBeNull());
    expect(window.localStorage.getItem(PAUSED_KEY)).toBeNull();
  });

  it("remembers the collapsed state of the sidebar", async () => {
    mockOnboardingApi(0);
    window.localStorage.setItem(PAUSED_KEY, "1");
    const view = renderProvider(demoContext);

    const panel = await screen.findByRole("complementary", { name: "Painel da visita guiada" });
    fireEvent.click(within(panel).getByRole("button", { name: "Ocultar painel da visita" }));
    expect(within(panel).queryByRole("navigation")).toBeNull();
    expect(within(panel).getByRole("button", { name: "Mostrar painel da visita" }).getAttribute("aria-expanded")).toBe("false");

    view.unmount();
    renderProvider(demoContext);
    const reloaded = await screen.findByRole("complementary", { name: "Painel da visita guiada" });
    expect(within(reloaded).getByRole("button", { name: "Mostrar painel da visita" })).toBeTruthy();
  });
});

describe("role guided tour (no demo script)", () => {
  beforeEach(() => {
    navigationMock.usePathname.mockReturnValue("/app/pl01/dashboards");
    navigationMock.useRouter.mockReturnValue({ push: navigationMock.push });
    const target = document.createElement("div");
    target.dataset.onboarding = "topbar";
    document.body.append(target);
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("keeps dismissing the tour from the popover close button and shows no sidebar", async () => {
    const fetchMock = mockOnboardingApi(0);
    renderProvider({ role: "N3_SAFETY", plantCode: "pl01", permissions: [], locale: "pt" });

    fireEvent.click(await screen.findByRole("button", { name: "Sair da visita guiada" }));

    await waitFor(() => expect(calledPaths(fetchMock)).toContain("/api/me/onboarding/dismiss"));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });
});
