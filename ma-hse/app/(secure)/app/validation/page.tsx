import { RoleCode } from "@prisma/client";
import { redirect } from "next/navigation";
import { AppHero, AppSectionHeader } from "@/components/ui/app-surface";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-link";
import { SewoValidationHistory } from "@/components/feature/sewo-validation-history";
import { SewoValidationQueue } from "@/components/feature/sewo-validation-queue";
import { getRequestSession } from "@/lib/auth/session";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { getLocalizedSewoUi } from "@/lib/services/sewo-ui-localization";
import { getPendingSewoValidationRows, getSewoValidationHistoryRows } from "@/lib/services/sewo-validation-service";
import { pageMetadata } from "@/lib/page-metadata";
import { formatNumber } from "@/lib/format";

export const generateMetadata = pageMetadata((ui) => ui.modules.validation);

export default async function GlobalValidationPage() {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");

  const canUseValidation = session.user.plantRoles.some((entry) => entry.role === RoleCode.N1_CORPORATE);
  if (!canUseValidation) redirect("/app/corporate");

  const uiLocale = await getServerUiLocale({ userLanguage: session.user.language });
  const [{ ui }, rows, historyRows] = await Promise.all([
    getLocalizedSewoUi(uiLocale),
    getPendingSewoValidationRows({
      userId: session.user.id,
      locale: uiLocale,
    }),
    getSewoValidationHistoryRows({
      userId: session.user.id,
    }),
  ]);

  return (
    <main id={MAIN_CONTENT_ID} className="mx-auto w-full max-w-none space-y-5 px-6 py-6">
      <AppHero
        eyebrow={ui.n1ValidationSewoSection}
        title={ui.n1ValidationTitle}
        description={ui.n1ValidationSubtitle}
        actions={<span className="app-chip">{formatNumber(rows.length, ui.locale)} {ui.pendingResult}</span>}
      />

      <section data-onboarding="sewo-approval-queue" className="space-y-4">
        <AppSectionHeader title={ui.n1ValidationSewoSection} />
        <SewoValidationQueue rows={rows} ui={ui} showPlant timeZone="UTC" />
      </section>

      <section data-onboarding="sewo-approval-history" className="space-y-4">
        <AppSectionHeader title={ui.n1ValidationHistorySection} />
        <SewoValidationHistory rows={historyRows} ui={ui} timeZone="UTC" />
      </section>
    </main>
  );
}
