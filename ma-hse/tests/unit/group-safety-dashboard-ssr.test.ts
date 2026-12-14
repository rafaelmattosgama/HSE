import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildGroupSafetyPlant } from "@/lib/group-safety-dashboard";
import { GROUP_SAFETY_DASHBOARD_LABEL_KEYS, pickLabels } from "@/lib/dashboard-labels";
import { getUiDictionary } from "@/lib/ui-language";

let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
import { GroupSafetyDashboard } from "@/components/feature/group-safety-dashboard";

const today = new Date("2026-01-31T12:00:00Z");
const date = new Date("2026-01-10T12:00:00Z");
const period = { year: 2026, month: 1, from: "2026-01-01", to: "2026-01-31", mode: "month", label: "2026-01-01 - 2026-01-31" };
const plant = buildGroupSafetyPlant({
  id: "a", code: "a", name: "Alpha", createdAt: new Date(period.from),
  communications: [{ type: "ACCIDENT", status: "CLOSED", classification: "MINOR", eventDatetime: date, reportedAt: date, updatedAt: date, lostDays: 1, unsafeActType: null, nearMissType: null }],
  kpiInputs: [{ year: 2026, month: 1, hoursWorked: 1000, updatedAt: date }], sewoRecords: [], actions: [],
}, { from: new Date(period.from), to: today, today, injuryDates: [date], safetyConfig: null });
const labels = pickLabels(getUiDictionary("en").dashboard, GROUP_SAFETY_DASHBOARD_LABEL_KEYS);

describe("group safety dashboard server render", () => {
  // React's server renderer leaves an SVG <title> empty when it has more than one child,
  // while the browser fills it in: hydration then fails on the corporate Operational and Risk views.
  it.each(["operational", "risk"])("writes the chart point tooltips in the server HTML (%s)", view => {
    search = `view=${view}`;
    const html = renderToString(createElement(GroupSafetyDashboard, { plants: [plant], locale: "en", period, loadedAt: today.toISOString(), labels }));
    const tooltips = Array.from(html.matchAll(/<circle[^>]*><title>([^<]*)<\/title>/g), match => match[1]);
    expect(tooltips.length).toBeGreaterThan(0);
    expect(tooltips.filter(text => !text.trim())).toEqual([]);
    expect(tooltips.some(text => text.includes("Jan"))).toBe(true);
  });
});
