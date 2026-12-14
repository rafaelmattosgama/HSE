import Link from "next/link";
import { redirect } from "next/navigation";
import { UserSettingsPanel } from "@/components/feature/user-settings-panel";
import { getRequestSession } from "@/lib/auth/session";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-link";
import { pageMetadata } from "@/lib/page-metadata";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { getUiDictionary } from "@/lib/ui-language";

export const generateMetadata = pageMetadata((ui) => ui.shell.profileTitle);

export default async function ProfilePage() {
  const session = await getRequestSession();
  if (!session?.user) {
    redirect("/login");
  }

  const primaryPlantCode = session.user.plantRoles.find((entry) => entry.plantCode)?.plantCode;
  const homeHref = primaryPlantCode
    ? `/app/${primaryPlantCode}/dashboards`
    : session.user.plantRoles.some((entry) => entry.role === "N0_ADMIN")
      ? "/app/settings"
      : "/app/corporate";
  const ui = getUiDictionary(await getServerUiLocale({ userLanguage: session.user.language }));

  return (
    <main id={MAIN_CONTENT_ID} className="mx-auto w-full max-w-none px-6 py-6">
      <div className="mb-5">
        <Link href={homeHref} className="app-toolbar inline-flex items-center gap-2">
          <span aria-hidden="true">←</span>
          <span>{ui.shell.backHome}</span>
        </Link>
      </div>
      <UserSettingsPanel
        initialName={session.user.name ?? ""}
        initialLanguage={session.user.language}
      />
    </main>
  );
}
