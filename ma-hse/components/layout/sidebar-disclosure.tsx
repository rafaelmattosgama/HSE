"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Plant sidebar on phones: below `md` the plant switcher and the module links
 * sit behind one "Menu" button, so each page starts with its own content.
 * From `md` up the sidebar is always shown. The menu closes after navigating.
 */
export function SidebarDisclosure({ label, summary, children }: { label: string; summary: string; children: ReactNode }) {
  const pathname = usePathname();
  const contentId = useId();
  const contentRef = useRef<HTMLDivElement | null>(null);
  // Remembers the page the menu was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  // The guided tour highlights sidebar links (driver.js marks the link with
  // `driver-active-element`). Open the menu so the highlight has something to point at.
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const observer = new MutationObserver(() => {
      if (content.querySelector(".driver-active-element")) setOpenOn(pathname);
    });
    observer.observe(content, { subtree: true, attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [pathname]);

  // A running tour measures the highlighted element again on resize.
  useEffect(() => {
    if (document.body.classList.contains("driver-active")) window.dispatchEvent(new Event("resize"));
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpenOn(open ? null : pathname)}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-1 text-left text-sm font-semibold text-slate-800 md:hidden"
      >
        <Menu className="h-5 w-5 shrink-0" aria-hidden="true" />
        {/* One text box, so the space between the two parts stays in the accessible name. */}
        <span className="min-w-0 flex-1 truncate">
          {label} <span className="ml-1 font-medium text-slate-500">{summary}</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div ref={contentRef} id={contentId} className={cn(open ? "mt-2 block pb-2" : "hidden", "md:mt-0 md:block md:pb-0")}>
        {children}
      </div>
    </>
  );
}
