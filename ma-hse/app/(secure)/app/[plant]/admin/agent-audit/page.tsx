import { redirect } from "next/navigation";
import { AgentAuditLogViewer } from "@/components/feature/agent-audit-log-viewer";
import { resolveAgentAuditAccess } from "@/lib/agent/audit-log-view";
import { ALL_PLANTS_SCOPE } from "@/lib/plant-scope";
import { plantPageMetadata } from "@/lib/page-metadata";
import { getAgentAuditUi } from "@/lib/agent-audit-ui";
import { getServerUiLocale } from "@/lib/server-ui-language";

export const generateMetadata = plantPageMetadata("admin");

export default async function AgentAuditPage({
  params,
}: {
  params: Promise<{ plant: string }>;
}) {
  const { plant } = await params;
  const access = await resolveAgentAuditAccess(plant);
  if ("error" in access) {
    redirect(plant === ALL_PLANTS_SCOPE ? "/app/corporate" : `/app/${plant}/admin`);
  }
  const ui = getAgentAuditUi(await getServerUiLocale());

  return (
    <>
      <header className="rounded-2xl bg-white p-6 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">{ui.eyebrow}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{ui.title}</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          {ui.description}
        </p>
      </header>

      <AgentAuditLogViewer plantCode={plant} />
    </>
  );
}
