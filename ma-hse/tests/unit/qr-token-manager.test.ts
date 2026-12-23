// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QrTokenManager } from "@/components/feature/qr-token-manager";
import type { PlantQrState, PlantQrStates } from "@/lib/plant-qr";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/pl01/admin" }));
vi.mock("qrcode", () => ({ default: { toDataURL: async () => "data:image/png;base64,test" } }));

const QR_URL = "/api/plants/pl01/admin/qr-tokens";
const STATUS_URL = "/api/plants/pl01/admin/qr-tokens/status";
const SWITCH_URL = "/api/plants/pl01/admin/qr-tokens/replacement";
const LEGACY_KEY = "ma-hse:qr:pl01:REPORT";

type Overrides = Partial<Record<"REPORT" | "KIOSK", Partial<PlantQrState>>>;

function qrState(overrides: Overrides = {}): PlantQrStates {
  const state = (type: "REPORT" | "KIOSK"): PlantQrState => ({
    type,
    active: false,
    createdAt: null,
    token: null,
    replacementAllowed: false,
    ...overrides[type],
  });
  return { REPORT: state("REPORT"), KIOSK: state("KIOSK") };
}

const RECOVERED_REPORT: Overrides = {
  REPORT: { active: true, token: "report-token", createdAt: "2026-12-01T10:00:00.000Z" },
};

// Node 26 ships its own localStorage (undefined without --localstorage-file), which hides jsdom's.
function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
  };
}

type Reply = { ok: boolean; data?: unknown; errorCode?: string; message?: string };

function mockFetch(replies: { qr?: Reply; status?: Reply; replacement?: Reply } = {}) {
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => ({
    json: async () => (url === STATUS_URL ? replies.status : url === SWITCH_URL ? replies.replacement : replies.qr) ?? { ok: false },
  })));
}

function renderCard(state: PlantQrStates, props: { reportGenerationBlocked?: boolean } = {}) {
  return render(createElement(QrTokenManager, { initialState: state, ...props }));
}

function button(name: string) {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  mockFetch();
  vi.spyOn(window, "confirm").mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("QR card without an active QR", () => {
  it("generates the plant's first QR only after confirmation", async () => {
    mockFetch({ qr: { ok: true, data: { type: "REPORT", token: "first-token", createdAt: "2026-12-23T09:00:00.000Z", replaced: false } } });
    renderCard(qrState());
    expect(screen.getByText("This plant has no Report QR token yet.")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();

    fireEvent.click(button("Generate Report QR token"));
    expect(window.confirm).toHaveBeenCalledWith("Generate the first Report QR token for this plant?");
    expect(fetch).not.toHaveBeenCalled();

    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.click(button("Generate Report QR token"));
    await waitFor(() => expect(screen.getByRole("img", { name: "REPORT QR code" })).toBeTruthy());
    expect(fetch).toHaveBeenCalledWith(QR_URL, expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ type: "REPORT", regenerate: true }),
    }));
    expect(screen.getByText("QR generated.")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toContain("/r/pl01/report?t=first-token");
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("blocks the report QR in demo mode but not the kiosk", () => {
    renderCard(qrState(), { reportGenerationBlocked: true });
    expect(button("Generate Report QR token").disabled).toBe(true);
    expect(screen.getByText("Unavailable in demo mode.")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "KIOSK" } });
    expect(button("Generate Kiosk QR token").disabled).toBe(false);
  });
});

describe("QR card with an active QR", () => {
  it("shows and shares the recovered QR while protecting it", async () => {
    renderCard(qrState(RECOVERED_REPORT));
    await waitFor(() => expect(screen.getByRole("img", { name: "REPORT QR code" })).toBeTruthy());
    expect(screen.getByRole("link").getAttribute("href")).toContain("/r/pl01/report?t=report-token");
    expect(screen.getByText("report-token")).toBeTruthy();
    expect(screen.getByText("Created on 2026-12-01")).toBeTruthy();
    for (const name of ["Copy link", "Open link", "Save image", "Print QR"]) {
      expect(button(name).disabled).toBe(false);
    }

    const replace = button("Replace Report QR token");
    expect(replace.disabled).toBe(true);
    expect(screen.getByText("The current QR is protected. To replace it, turn on \"Allow replacing the QR\".")).toBeTruthy();
    fireEvent.click(replace);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks for one reading when the server does not hold the QR yet", () => {
    renderCard(qrState({ REPORT: { active: true } }));
    expect(screen.getByText(/has not been read since the update/)).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("replaces the QR only once the switch is on, and shows the switch off afterwards", async () => {
    mockFetch({
      replacement: {
        ok: true,
        data: { type: "REPORT", active: true, createdAt: "2026-12-01T10:00:00.000Z", token: "report-token", replacementAllowed: true },
      },
      qr: { ok: true, data: { type: "REPORT", token: "new-token", createdAt: "2026-12-23T09:00:00.000Z", replaced: true } },
    });
    vi.mocked(window.confirm).mockReturnValue(true);
    renderCard(qrState(RECOVERED_REPORT));

    fireEvent.click(screen.getByRole("switch", { name: "Allow replacing the QR" }));
    await waitFor(() => expect(button("Replace Report QR token").disabled).toBe(false));
    expect(fetch).toHaveBeenCalledWith(SWITCH_URL, expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ type: "REPORT", enabled: true }),
    }));

    fireEvent.click(button("Replace Report QR token"));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("will stop working"));
    await waitFor(() => expect(screen.getByText("QR replaced. The previous QR no longer works.")).toBeTruthy());
    expect(screen.getByRole("link").getAttribute("href")).toContain("t=new-token");
    expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false);
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("falls back to protection when the server refuses the replacement", async () => {
    mockFetch({ qr: { ok: false, errorCode: "QR_REPLACEMENT_LOCKED", message: "locked" } });
    vi.mocked(window.confirm).mockReturnValue(true);
    renderCard(qrState({ REPORT: { ...RECOVERED_REPORT.REPORT, replacementAllowed: true } }));
    fireEvent.click(button("Replace Report QR token"));
    await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false));
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("protects the kiosk QR the same way", () => {
    renderCard(qrState({ KIOSK: { active: true, token: "kiosk-token", createdAt: "2026-12-01T10:00:00.000Z" } }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "KIOSK" } });
    expect(button("Replace Kiosk QR token").disabled).toBe(true);
    expect(screen.getByRole("link").getAttribute("href")).toContain("/r/pl01/kiosk?t=kiosk-token");
  });
});

describe("QR copies left in this browser by older versions", () => {
  const saved = JSON.stringify({
    type: "REPORT",
    token: "existing-token",
    publicUrl: "http://localhost/r/pl01/report?t=existing-token",
    qrDataUrl: "data:image/png;base64,existing",
  });

  it("hands the copy to the server once and then forgets it", async () => {
    localStorage.setItem(LEGACY_KEY, saved);
    mockFetch({ status: { ok: true, data: { active: true } } });
    renderCard(qrState({ REPORT: { active: true } }));
    await waitFor(() => expect(screen.getByRole("link").getAttribute("href")).toContain("t=existing-token"));
    expect(fetch).toHaveBeenCalledWith(STATUS_URL, expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ type: "REPORT", token: "existing-token" }),
    }));
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("warns and forgets a copy that no longer works", async () => {
    localStorage.setItem(LEGACY_KEY, saved);
    mockFetch({ status: { ok: true, data: { active: false } } });
    renderCard(qrState({ REPORT: { active: true } }));
    await waitFor(() => expect(screen.getByText(
      "The link saved in this browser was revoked or replaced and no longer works.",
    )).toBeTruthy());
    expect(screen.queryByRole("link")).toBeNull();
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("keeps the copy for the next visit when the server cannot be reached", async () => {
    localStorage.setItem(LEGACY_KEY, saved);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    renderCard(qrState({ REPORT: { active: true } }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(localStorage.getItem(LEGACY_KEY)).toBe(saved);
  });

  it("still renders the card, without a status request, when the browser blocks storage", () => {
    vi.stubGlobal("localStorage", {
      ...memoryStorage(),
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    renderCard(qrState({ REPORT: { active: true } }));
    expect(screen.getByRole("button", { name: "Replace Report QR token" })).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("drops the copy without asking when the server already holds the QR", () => {
    localStorage.setItem(LEGACY_KEY, saved);
    renderCard(qrState(RECOVERED_REPORT));
    expect(fetch).not.toHaveBeenCalled();
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });
});
