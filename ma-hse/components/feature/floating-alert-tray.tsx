import type { ReactNode } from "react";

/**
 * One fixed tray for the floating alert stacks (actions, S-EWO approvals), so
 * they never overlap and scroll inside the screen on short or narrow screens.
 * Hidden while every stack inside renders nothing.
 */
export function FloatingAlertTray({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-2 top-22 z-[96] max-h-[calc(100dvh-6.5rem)] space-y-3 overflow-y-auto overscroll-contain p-2 empty:hidden sm:left-auto sm:w-[29rem]">
      {children}
    </div>
  );
}
