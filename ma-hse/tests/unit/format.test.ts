import { afterEach, describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";

// The production container formats in en-US and UTC, the browser in the user's language and zone.
// A date or number rendered by both must come out the same, or React reports a hydration error.
describe("lib/format", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it("formats a timestamp in the given zone, whatever zone the runtime is in", () => {
    const value = "2026-07-01T23:30:00.000Z";
    const options = { locale: "pt-PT", timeZone: "Europe/Lisbon" };

    process.env.TZ = "UTC";
    const inUtcRuntime = formatDateTime(value, options);
    process.env.TZ = "Asia/Tokyo";
    const inTokyoRuntime = formatDateTime(value, options);

    expect(inUtcRuntime).toBe("02/07/2026, 00:30");
    expect(inTokyoRuntime).toBe(inUtcRuntime);
  });

  it("uses the given language for the date order and separators", () => {
    const value = new Date("2026-12-11T09:05:00.000Z");

    expect(formatDateTime(value, { locale: "de-DE", timeZone: "UTC" })).toBe("11.12.2026, 09:05");
    expect(formatDateTime(value, { locale: "en-GB", timeZone: "Europe/Rome" })).toBe("11/12/2026, 10:05");
    expect(formatDate(value, { locale: "pl-PL", timeZone: "UTC" })).toBe("11.12.2026");
  });

  it("keeps the calendar day of a date-only value when it is formatted in UTC", () => {
    process.env.TZ = "America/New_York";

    expect(formatDate("1990-03-04", { locale: "pt-PT", timeZone: "UTC" })).toBe("04/03/1990");
  });

  it("shows a dash instead of failing on an empty or invalid value", () => {
    expect(formatDate("", { locale: "pt-PT", timeZone: "UTC" })).toBe("—");
    expect(formatDateTime("not a date", { locale: "pt-PT", timeZone: "UTC" })).toBe("—");
  });

  it("formats numbers in the given language", () => {
    expect(formatNumber(1234567.5, "de")).toBe("1.234.567,5");
    expect(formatNumber(1234, "en")).toBe("1,234");
    expect(formatNumber(0.456, "en", { style: "percent", maximumFractionDigits: 1 })).toBe("45.6%");
  });
});
