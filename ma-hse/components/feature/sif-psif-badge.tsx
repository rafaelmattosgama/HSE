import type { ReactNode } from "react";
import type { SifPsifResult } from "@/lib/sewo-sif-psif";
import { cn } from "@/lib/utils";

// SIF and PSIF are solid chips so they stand out from ordinary statuses. Every
// S-EWO screen (form, validation queue, approval alert) uses this one style.
const SIF_PSIF_CLASS: Record<SifPsifResult, string> = {
  SIF: "border-red-200 bg-red-600 text-white",
  PSIF: "border-amber-300 bg-amber-300 text-amber-950",
  NO_PSIF: "border-slate-200 bg-slate-100 text-slate-700",
  PENDING: "border-slate-200 bg-white text-slate-600",
};

export function SifPsifBadge({ result, className, children }: { result: SifPsifResult; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex w-fit items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wide", SIF_PSIF_CLASS[result], className)}>
      {children}
    </span>
  );
}
