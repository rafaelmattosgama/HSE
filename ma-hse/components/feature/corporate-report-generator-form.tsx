"use client";

import { useState } from "react";
import type { CorporateReportFormLabels } from "@/lib/corporate-reports-ui";

type PlantOption = {
  id: string;
  code: string;
  name: string;
};

type CorporateReportGeneratorFormProps = {
  action: (formData: FormData) => void | Promise<void>;
  plants: PlantOption[];
  allowGlobal?: boolean;
  labels: CorporateReportFormLabels;
};

export function CorporateReportGeneratorForm({ action, plants, allowGlobal = true, labels }: CorporateReportGeneratorFormProps) {
  const [scope, setScope] = useState<"GLOBAL" | "FACTORY">(allowGlobal ? "GLOBAL" : "FACTORY");

  return (
    <form action={action} className="mt-4 grid gap-3 md:grid-cols-6">
      <label className="space-y-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.reportType}</span>
        <select name="reportType" className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700" defaultValue="MONTHLY">
          <option value="WEEKLY_DIGEST">{labels.typeLabels.WEEKLY_DIGEST}</option>
          <option value="MONTHLY">{labels.typeLabels.MONTHLY}</option>
          <option value="ANNUAL">{labels.typeLabels.ANNUAL}</option>
        </select>
      </label>

      <label className="space-y-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.reportScope}</span>
        <select
          name="scope"
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          value={scope}
          onChange={(event) => setScope(event.target.value as "GLOBAL" | "FACTORY")}
          required
        >
          {allowGlobal ? <option value="GLOBAL">{labels.scopeGlobal}</option> : null}
          <option value="FACTORY">{labels.scopeFactory}</option>
        </select>
      </label>

      {scope === "FACTORY" ? (
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.factory}</span>
          <select name="factoryId" className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700" required>
            <option value="">{labels.selectFactory}</option>
            {plants.map((plant) => (
              <option key={plant.id} value={plant.id}>
                {plant.code.toUpperCase()} - {plant.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label className="space-y-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.periodStart}</span>
        <input name="periodStart" type="date" className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700" required />
      </label>

      <label className="space-y-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.periodEnd}</span>
        <input name="periodEnd" type="date" className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700" required />
      </label>

      <div className="flex items-end">
        <button type="submit" className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)] hover:opacity-90">
          {labels.submit}
        </button>
      </div>
    </form>
  );
}
