// One status→colour map for the whole app, so the same state reads the same in
// every module. The classes are the normal-theme status chips (they pass AA);
// app/globals.css remaps them to the semantic tokens in the black theme.
// Client components import this module: keep it free of imports.
export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

export const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  neutral: "bg-slate-100 text-slate-600",
  info: "bg-sky-100 text-sky-700",
  success: "bg-emerald-100 text-emerald-700",
  warning: "bg-amber-100 text-amber-700",
  danger: "bg-red-100 text-red-700",
};

/** Takes the value of normalizeCommunicationStatus (lib/helpers.ts). */
export function communicationStatusTone(normalized: "to_do" | "closed" | "on_going" | "in_validation" | "reject"): StatusTone {
  if (normalized === "closed") return "success";
  if (normalized === "in_validation") return "neutral";
  if (normalized === "on_going") return "warning";
  return "danger";
}

export function actionStatusTone(status: string): StatusTone {
  const normalized = status.toUpperCase();
  if (normalized === "CLOSED") return "success";
  if (normalized === "ONGOING") return "warning";
  return "danger";
}

export function validationDecisionTone(status: "APPROVED" | "REJECTED"): StatusTone {
  return status === "APPROVED" ? "success" : "danger";
}
