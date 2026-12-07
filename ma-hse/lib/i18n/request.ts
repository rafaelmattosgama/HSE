import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { isDemoMode } from "@/lib/demo-mode";
import { pickLocale } from "@/lib/i18n/pick-locale";

const COOKIE_NAME = "ehs_locale";

async function resolveLocale(): Promise<string> {
  const cookieStore = await cookies();
  const headerStore = await headers();
  return pickLocale({
    cookieLocale: cookieStore.get(COOKIE_NAME)?.value,
    acceptLanguage: headerStore.get("accept-language"),
    demoMode: isDemoMode(),
  });
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return {
    locale,
    timeZone: "UTC",
    messages: (await import(`@/messages/${locale}.json`)).default,
  };
});
