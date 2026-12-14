// @vitest-environment jsdom

import { createElement, useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TablePagination, usePagedRows } from "@/components/ui/table-pagination";

function items(count: number) {
  return Array.from({ length: count }, (_, index) => `Row ${index + 1}`);
}

function PagedList({ initialRows, initialKey = "a" }: { initialRows: string[]; initialKey?: string }) {
  const [rows, setRows] = useState(initialRows);
  const [resetKey, setResetKey] = useState(initialKey);
  const pager = usePagedRows(rows, resetKey);

  return createElement(
    "div",
    null,
    createElement("button", { type: "button", onClick: () => setResetKey((key) => `${key}!`) }, "Change filter"),
    createElement("button", { type: "button", onClick: () => setRows((current) => current.slice(0, 90)) }, "Delete rows"),
    createElement(
      "div",
      { "data-testid": "results" },
      createElement("ul", null, pager.pageRows.map((row) => createElement("li", { key: row }, row))),
    ),
    createElement(TablePagination, { pager }),
  );
}

function shownRows() {
  return within(screen.getByTestId("results")).getAllByRole("listitem").map((item) => item.textContent);
}

describe("table pagination", () => {
  afterEach(() => cleanup());

  it("shows 50 rows per page and moves between pages", () => {
    render(createElement(PagedList, { initialRows: items(120) }));

    const nav = screen.getByRole("navigation", { name: "Table pages" });
    expect(shownRows()).toHaveLength(50);
    expect(shownRows()[0]).toBe("Row 1");
    expect(within(nav).getByText("1–50 of 120")).toBeTruthy();
    expect(within(nav).getByText("Page 1 of 3")).toBeTruthy();
    expect((within(nav).getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(nav).getByRole("button", { name: "Next" }));
    expect(shownRows()[0]).toBe("Row 51");
    expect(within(nav).getByText("51–100 of 120")).toBeTruthy();

    fireEvent.click(within(nav).getByRole("button", { name: "Next" }));
    expect(shownRows()).toHaveLength(20);
    expect(within(nav).getByText("101–120 of 120")).toBeTruthy();
    expect((within(nav).getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    // "Next" is now disabled, so keyboard focus moves to "Previous".
    expect(document.activeElement).toBe(within(nav).getByRole("button", { name: "Previous" }));

    fireEvent.click(within(nav).getByRole("button", { name: "Previous" }));
    expect(within(nav).getByText("Page 2 of 3")).toBeTruthy();
    fireEvent.click(within(nav).getByRole("button", { name: "Previous" }));
    expect(document.activeElement).toBe(within(nav).getByRole("button", { name: "Next" }));
  });

  it("counts each of two quick clicks made before the table re-renders", () => {
    render(createElement(PagedList, { initialRows: items(120) }));
    const next = screen.getByRole("button", { name: "Next" });

    act(() => {
      next.click();
      next.click();
    });
    expect(screen.getByText("Page 3 of 3")).toBeTruthy();
  });

  it("goes back to the first page when filters or sort change", () => {
    render(createElement(PagedList, { initialRows: items(120) }));

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Change filter" }));
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();
    expect(shownRows()[0]).toBe("Row 1");
  });

  it("keeps the page after a delete, clamped to the last page", () => {
    render(createElement(PagedList, { initialRows: items(120) }));

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 3 of 3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete rows" }));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    expect(screen.getByText("51–90 of 90")).toBeTruthy();
  });

  it("shows no page navigation when everything fits on one page", () => {
    render(createElement(PagedList, { initialRows: items(50) }));

    expect(shownRows()).toHaveLength(50);
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
