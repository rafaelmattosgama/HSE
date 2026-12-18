import type { ReactNode } from "react";
import { RoleCode } from "@prisma/client";
import { redirect } from "next/navigation";
import { BackupManager } from "@/components/feature/backup-manager";
import { getRequestSession } from "@/lib/auth/session";
import { describeBackupJob, findActiveBackupJob, findLatestCompletedExportJob, findLatestRestoreJob } from "@/lib/backup/backup-jobs";
import { BACKUP_KEYS, deleteExpiredBackupObjects, headBackupObject } from "@/lib/backup/backup-storage";
import { getOutboundEmailBlock } from "@/lib/backup/platform-flags";
import { getBackupUi } from "@/lib/backup-ui";
import { getDemoModeUi } from "@/lib/demo-mode-ui";
import { env } from "@/lib/env";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-link";
import { pageMetadata } from "@/lib/page-metadata";

// The single main landmark of the page, shared by the demo notice and the backup manager.
function BackupMain({ className, children }: { className: string; children: ReactNode }) {
  return <main id={MAIN_CONTENT_ID} className={className}>{children}</main>;
}

export const generateMetadata = pageMetadata((_ui, locale) => getBackupUi(locale).title);

export default async function BackupSettingsPage() {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");
  if (!session.user.plantRoles.some((entry) => entry.role === RoleCode.N0_ADMIN)) redirect("/app/corporate");

  // Demo instance: the backup bucket and pg tools belong to production (spec §6).
  if (env.DEMO_MODE) {
    const demoUi = getDemoModeUi(await getServerUiLocale({ userLanguage: session.user.language }));
    return (
      <BackupMain className="mx-auto w-full max-w-5xl px-6 py-6">
        <p className="rounded-2xl border border-amber-300 bg-amber-50 p-6 text-sm font-medium text-amber-900">{demoUi.backupUnavailable}</p>
      </BackupMain>
    );
  }

  const uiLocale = await getServerUiLocale({ userLanguage: session.user.language });
  const ui = getBackupUi(uiLocale);
  const [activeJob, latestExport, latestRestore, preRestore, emailBlock] = await Promise.all([
    findActiveBackupJob().then((job) => (job ? describeBackupJob(job) : null)).catch(() => null),
    findLatestCompletedExportJob().catch(() => null),
    findLatestRestoreJob().catch(() => null),
    headBackupObject(BACKUP_KEYS.preRestore).catch(() => null),
    getOutboundEmailBlock().catch(() => null),
    // Spec §6: expired temporary files are also cleaned when the page opens (no scheduler).
    deleteExpiredBackupObjects().catch(() => 0),
  ]);

  return (
    <BackupMain className="mx-auto w-full max-w-5xl space-y-6 px-6 py-6">
      <header className="rounded-2xl bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">{ui.eyebrow}</p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">{ui.title}</h1>
        <p className="mt-2 text-sm text-slate-600">{ui.intro}</p>
      </header>
      <BackupManager
        locale={uiLocale}
        environment={env.APP_ENV}
        activeJob={activeJob}
        latestExport={latestExport}
        latestRestore={latestRestore}
        preRestore={preRestore ? { size: preRestore.size, createdAt: preRestore.lastModified?.toISOString() ?? null } : null}
        emailBlock={emailBlock}
      />
    </BackupMain>
  );
}
