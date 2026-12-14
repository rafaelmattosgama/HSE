import type { ReactNode } from "react";
import { STATUS_TONE_CLASS, type StatusTone } from "@/lib/status-tone";
import { cn } from "@/lib/utils";

export function StatusBadge({ tone, className, children }: { tone: StatusTone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-center text-xs font-semibold", STATUS_TONE_CLASS[tone], className)}>
      {children}
    </span>
  );
}
