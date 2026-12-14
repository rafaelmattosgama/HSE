// Dates and numbers that render on the server and again in the browser must not depend on either
// runtime's defaults: the production container formats in en-US and UTC, the browser in the user's
// language and zone, and the difference breaks hydration. Every function here takes the locale and
// the time zone explicitly.
// - Plant pages pass the plant's zone (Plant.timezone).
// - Pages without a plant pass "UTC" and show "UTC" next to the value.
// - Date-only values (birth dates, hire dates) are stored at midnight UTC: format them in "UTC".

export type DateFormatOptions = { locale: string; timeZone: string };

type DateInput = Date | string | number;

const DATE_PARTS: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" };
const TIME_PARTS: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };

function format(value: DateInput, parts: Intl.DateTimeFormatOptions, { locale, timeZone }: DateFormatOptions) {
  const date = value === "" ? null : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, { ...parts, timeZone }).format(date);
}

export function formatDate(value: DateInput, options: DateFormatOptions) {
  return format(value, DATE_PARTS, options);
}

export function formatDateTime(value: DateInput, options: DateFormatOptions) {
  return format(value, { ...DATE_PARTS, ...TIME_PARTS }, options);
}

export function formatMonthYear(value: DateInput, options: DateFormatOptions) {
  return format(value, { month: "2-digit", year: "numeric" }, options);
}

/** Short month name without the abbreviation dot, first letter upper case ("Dec", "Dez", "Déc"). */
export function formatShortMonth(year: number, month: number, locale: string) {
  const label = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, 1)))
    .replace(/\.$/, "");
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

/** Month and year for chart axes and month lists: "Dec 2026" in English, "Dez 2026" in Portuguese. */
export function formatShortMonthYear(year: number, month: number, locale: string) {
  return `${formatShortMonth(year, month, locale)} ${year}`;
}

export function formatNumber(value: number, locale: string, options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(locale, options).format(value);
}
