import type { DemoModeUi } from "@/lib/demo-mode-ui";

export type DemoSwitchResult = { ok: true; redirectTo: string } | { ok: false; errorCode: string };

/** Turns demo mode on or off (both endpoints are always served by production). */
export async function switchDemoMode(active: boolean): Promise<DemoSwitchResult> {
  try {
    const response = await fetch(`/api/demo-mode/${active ? "activate" : "deactivate"}`, { method: "POST" });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: { redirectTo?: string }; errorCode?: string } | null;
    if (response.ok && body?.ok && body.data?.redirectTo) return { ok: true, redirectTo: body.data.redirectTo };
    return { ok: false, errorCode: body?.errorCode ?? "DEMO_SWITCH_FAILED" };
  } catch {
    return { ok: false, errorCode: "DEMO_SWITCH_FAILED" };
  }
}

export function demoSwitchErrorMessage(errorCode: string, ui: DemoModeUi) {
  if (errorCode === "DEMO_NO_ROLE") return ui.errorNoRole;
  if (errorCode === "DEMO_SESSION_TOO_OLD") return ui.errorSessionTooOld;
  return ui.errorGeneric;
}
