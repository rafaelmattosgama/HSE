// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SewoLeaveSection, type SewoLeaveValues } from "@/components/feature/sewo-leave-section";
import { getSewoLeaveCopy } from "@/lib/sewo-ui";

const copy = getSewoLeaveCopy("pt");

const baseLeave: SewoLeaveValues = {
  expectedReturnDate: null,
  returnDate: null,
  hasLeave: false,
  leaveOngoing: false,
  lostDays: null,
  classification: null,
  isFatal: false,
};

function renderSection(
  overrides: Partial<SewoLeaveValues> = {},
  sewoId: string | null = "S",
) {
  return render(
    createElement(SewoLeaveSection, {
      plantCode: "P",
      sewoId,
      initial: { ...baseLeave, ...overrides },
      copy,
    }),
  );
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SewoLeaveSection", () => {
  it("asks to save the S-EWO first when it has no id", () => {
    renderSection({}, null);
    expect(screen.getByText(copy.saveFirst)).toBeTruthy();
    expect(screen.queryByRole("button", { name: copy.save })).toBeNull();
  });

  it("hides the date inputs for fatal accidents", () => {
    const { container } = renderSection({ isFatal: true, classification: "FATAL", hasLeave: true });
    expect(screen.getByText(copy.fatalNoDates)).toBeTruthy();
    expect(container.querySelectorAll("input")).toHaveLength(0);
  });

  it("shows initial dates, lost days and classification", () => {
    renderSection({
      expectedReturnDate: "2026-12-01",
      returnDate: "2026-12-05",
      hasLeave: true,
      lostDays: 3,
      classification: "MINOR",
    });
    expect((screen.getByLabelText(copy.expectedReturnDate) as HTMLInputElement).value).toBe("2026-12-01");
    expect((screen.getByLabelText(copy.returnDate) as HTMLInputElement).value).toBe("2026-12-05");
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("Lesão ligeira")).toBeTruthy();
  });

  it("PATCHes the leave dates, then shows the returned values and the saved message", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ok: true,
        data: {
          communicationId: "c1",
          expectedReturnDate: "2026-12-01",
          returnDate: "2026-12-10",
          hasLeave: true,
          leaveOngoing: false,
          lostDays: 8,
          classification: "MINOR",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderSection({ expectedReturnDate: "2026-12-01", hasLeave: true, leaveOngoing: true, lostDays: 2, classification: "MINOR" });

    fireEvent.change(screen.getByLabelText(copy.returnDate), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByRole("button", { name: copy.save }));

    await waitFor(() => expect(screen.getByText(copy.saved)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/plants/P/sewo/S/leave");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ expectedReturnDate: "2026-12-01", returnDate: "2026-12-10" });
    expect(screen.getByText("8")).toBeTruthy();
    expect(screen.queryByText(copy.ongoing)).toBeNull();
  });

  it("sends empty dates as null", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ok: true,
        data: {
          communicationId: "c1",
          expectedReturnDate: null,
          returnDate: null,
          hasLeave: false,
          leaveOngoing: false,
          lostDays: null,
          classification: null,
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderSection({ expectedReturnDate: "2026-12-01", hasLeave: true, leaveOngoing: true, lostDays: 2, classification: "MINOR" });

    fireEvent.change(screen.getByLabelText(copy.expectedReturnDate), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: copy.save }));

    await waitFor(() => expect(screen.getByText(copy.saved)).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ expectedReturnDate: null, returnDate: null });
    expect(screen.getByText(copy.noLeave)).toBeTruthy();
  });

  it("shows the error message and no saved message when the API fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ ok: false, errorCode: "VALIDATION_ERROR", message: "Data inválida" })),
    );
    renderSection({ expectedReturnDate: "2026-12-01", hasLeave: true });

    fireEvent.click(screen.getByRole("button", { name: copy.save }));

    await waitFor(() => expect(screen.getByText("Data inválida")).toBeTruthy());
    expect(screen.queryByText(copy.saved)).toBeNull();
  });

  it("shows the ongoing badge, or the no-leave notice", () => {
    renderSection({ expectedReturnDate: "2026-12-30", hasLeave: true, leaveOngoing: true, lostDays: 4, classification: "MINOR" });
    expect(screen.getByText(copy.ongoing)).toBeTruthy();
    cleanup();
    renderSection({ hasLeave: false });
    expect(screen.getByText(copy.noLeave)).toBeTruthy();
  });
});
