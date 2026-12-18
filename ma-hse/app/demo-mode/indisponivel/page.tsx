import { DemoUnavailableActions } from "@/components/layout/demo-unavailable-actions";
import { getDemoModeUi } from "@/lib/demo-mode-ui";
import { getServerUiLocale } from "@/lib/server-ui-language";

export const dynamic = "force-dynamic";

// Shown instead of a demo page while the demo resets ("reiniciar") or is down ("em-baixo").
export default async function DemoUnavailablePage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const { motivo } = await searchParams;
  const resetting = motivo === "reiniciar";
  const locale = await getServerUiLocale();
  const ui = getDemoModeUi(locale);
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <div className="w-full max-w-lg rounded-2xl border border-amber-300 bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700">{ui.toggleLabel}</p>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">{resetting ? ui.resettingTitle : ui.downTitle}</h1>
        <p className="mt-3 text-sm text-slate-600">{resetting ? ui.resettingBody : ui.downBody}</p>
        <DemoUnavailableActions locale={locale} refreshAfterMs={resetting ? 5_000 : 15_000} />
      </div>
    </main>
  );
}
