"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { UiDictionary } from "@/lib/ui-language";
import { cn } from "@/lib/utils";

export const TABLE_PAGE_SIZE = 50;

export type TablePaginationLabels = UiDictionary["pagination"];

// English fallback. Pages pass `ui.pagination` for the viewer's language; importing the
// dictionary here would ship every language to the browser.
export const DEFAULT_TABLE_PAGINATION_LABELS: TablePaginationLabels = {
  navigation: "Table pages",
  range: "{from}–{to} of {total}",
  previous: "Previous",
  next: "Next",
  page: "Page {page} of {pages}",
};

export type PagedRows<T> = {
  page: number;
  pageCount: number;
  pageRows: T[];
  from: number;
  to: number;
  total: number;
  /** Moves from the latest page, so quick repeated clicks each count. */
  movePage: (delta: number) => void;
};

function fill(template: string, values: Record<string, number>) {
  return Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), template);
}

/**
 * Shows `rows` one page at a time. Filters, search, counts and exports keep working on
 * the full list. A new `resetKey` (filters or sort changed) goes back to page 1; when rows
 * shrink (a delete) the page is kept, clamped to the last page.
 */
export function usePagedRows<T>(rows: T[], resetKey: string, pageSize = TABLE_PAGE_SIZE): PagedRows<T> {
  const [paging, setPaging] = useState({ key: resetKey, page: 1 });
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(paging.key === resetKey ? paging.page : 1, pageCount);
  const start = (page - 1) * pageSize;
  const clampPage = (value: number) => Math.min(Math.max(value, 1), pageCount);

  return {
    page,
    pageCount,
    pageRows: rows.slice(start, start + pageSize),
    from: rows.length ? start + 1 : 0,
    to: Math.min(start + pageSize, rows.length),
    total: rows.length,
    movePage: (delta) =>
      setPaging((current) => ({
        key: resetKey,
        page: clampPage(Math.min(current.key === resetKey ? current.page : 1, pageCount) + delta),
      })),
  };
}

const PAGE_BUTTON_CLASS =
  "inline-flex min-h-10 items-center gap-1 rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11";

// The pager stays where it is on page change: scrolling up to the table would put rows under
// the pointer, and a double click on "Next" would then open a row.
export function TablePagination({
  pager,
  labels = DEFAULT_TABLE_PAGINATION_LABELS,
  className,
}: {
  pager: PagedRows<unknown>;
  labels?: TablePaginationLabels;
  className?: string;
}) {
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  if (pager.pageCount <= 1) return null;

  function move(delta: number) {
    pager.movePage(delta);
    // The clicked button turns disabled on the first or last page; keep keyboard focus nearby.
    const target = pager.page + delta;
    if (target <= 1) nextRef.current?.focus();
    if (target >= pager.pageCount) previousRef.current?.focus();
  }

  return (
    <nav aria-label={labels.navigation} className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <p aria-live="polite" className="text-sm text-slate-600">
        {fill(labels.range, { from: pager.from, to: pager.to, total: pager.total })}
      </p>
      <div className="flex items-center gap-2">
        <button ref={previousRef} type="button" onClick={() => move(-1)} disabled={pager.page <= 1} className={PAGE_BUTTON_CLASS}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          {labels.previous}
        </button>
        <span className="px-1 text-sm font-medium text-slate-700">
          {fill(labels.page, { page: pager.page, pages: pager.pageCount })}
        </span>
        <button ref={nextRef} type="button" onClick={() => move(1)} disabled={pager.page >= pager.pageCount} className={PAGE_BUTTON_CLASS}>
          {labels.next}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
