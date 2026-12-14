"use client";

import { useEffect, useLayoutEffect, useRef, type HTMLAttributes, type RefObject } from "react";
import { cn } from "@/lib/utils";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "summary",
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

type OpenDialog = { overlay: HTMLElement; panel: HTMLElement };

// Every mounted Dialog. Several can be open together (the plant layout opens
// its alert dialogs on page load), and only the one painted on top may react
// to keys and hold focus.
const openDialogs: OpenDialog[] = [];

function zIndexOf(element: HTMLElement) {
  const value = Number.parseInt(window.getComputedStyle(element).zIndex, 10);
  return Number.isFinite(value) ? value : 0;
}

function topDialog() {
  let top: OpenDialog | undefined;
  for (const entry of openDialogs) {
    if (!top) {
      top = entry;
      continue;
    }
    const difference = zIndexOf(entry.overlay) - zIndexOf(top.overlay);
    // Same z-index: the later element in the document paints on top.
    const later = Boolean(top.overlay.compareDocumentPosition(entry.overlay) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (difference > 0 || (difference === 0 && later)) top = entry;
  }
  return top;
}

// True when another overlay that does not use this component (the fire
// equipment alert, for example) is painted over the panel. The panel then
// leaves focus alone, so keyboard users can reach the overlay they can see.
function isCovered(panel: HTMLElement) {
  if (typeof document.elementFromPoint !== "function") return false;
  const rect = panel.getBoundingClientRect();
  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, window.innerHeight);
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, window.innerWidth);
  // No layout (jsdom) or the panel is off screen: nothing to compare against.
  if (bottom <= top || right <= left) return false;
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  return Boolean(hit && !panel.contains(hit));
}

function focusableElements(panel: HTMLElement) {
  const all = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => !element.closest("[hidden],[inert]"));
  // Skip controls without a box (display: none, such as a hidden file input).
  // Without layout (jsdom) nothing has a box, so keep them all.
  const rendered = all.filter((element) => element.getClientRects().length > 0);
  return rendered.length > 0 ? rendered : all;
}

export type DialogProps = Omit<HTMLAttributes<HTMLDivElement>, "role"> & {
  /**
   * Called on Escape. Leave it out when the dialog has no cancel or close
   * control of its own (alerts that must be acknowledged, required choices):
   * Escape then does nothing.
   */
  onClose?: () => void;
  /** Escape does nothing while this is true, for example while saving. */
  closeDisabled?: boolean;
  role?: "dialog" | "alertdialog";
  /** Element focused on open. Defaults to the panel, so the dialog's name is announced first. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Classes for the full-screen backdrop: z-index, colour, padding, alignment. */
  overlayClassName?: string;
};

/**
 * Modal dialog: role and aria-modal on the panel, focus moved in on open,
 * Tab kept inside, Escape through `onClose`, focus returned on close. Render
 * it only while open. Give the panel an accessible name with
 * `aria-labelledby` (or `aria-label`). The backdrop scrolls, so add `my-auto`
 * or `m-auto` to the panel to centre it without clipping on short screens.
 */
export function Dialog({
  onClose,
  closeDisabled = false,
  role = "dialog",
  initialFocusRef,
  overlayClassName,
  className,
  children,
  ...panelProps
}: DialogProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ onClose, closeDisabled, initialFocusRef });

  useEffect(() => {
    latest.current = { onClose, closeDisabled, initialFocusRef };
  });

  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    const panel = panelRef.current;
    if (!overlay || !panel) return;

    const entry: OpenDialog = { overlay, panel };
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openDialogs.push(entry);
    if (topDialog() === entry && !isCovered(panel)) {
      (latest.current.initialFocusRef?.current ?? panel).focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || topDialog() !== entry) return;

      if (event.key === "Escape") {
        const { onClose: close, closeDisabled: disabled } = latest.current;
        if (close && !disabled) {
          event.preventDefault();
          close();
        }
        return;
      }

      if (event.key !== "Tab" || isCovered(panel)) return;
      const focusable = focusableElements(panel);
      const active = document.activeElement;
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!active || !panel.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      openDialogs.splice(openDialogs.indexOf(entry), 1);
      // Layout cleanup runs before React removes the panel, so this still
      // knows whether focus was inside it. Focus moved elsewhere on purpose
      // stays where it is.
      const active = document.activeElement;
      if (active && active !== document.body && !panel.contains(active)) return;
      const next = topDialog();
      if (next) {
        next.panel.focus();
      } else if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  return (
    <div ref={overlayRef} className={cn("fixed inset-0 flex overflow-y-auto", overlayClassName)}>
      <div
        {...panelProps}
        ref={panelRef}
        role={role}
        aria-modal="true"
        tabIndex={-1}
        className={cn("outline-none", className)}
      >
        {children}
      </div>
    </div>
  );
}
