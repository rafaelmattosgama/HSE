import { BASE_N0_MASTER_DATA_UI, getStaticN0MasterDataUi, type N0MasterDataUi } from "@/lib/master-data-ui";
import { MASTER_DATA_UI_TRANSLATIONS } from "@/lib/services/master-data-ui-translations";
import { normalizeUiLocale } from "@/lib/ui-locale";

export async function getLocalizedN0MasterDataUi(locale: string): Promise<N0MasterDataUi> {
  if (locale === "en") {
    return JSON.parse(JSON.stringify(BASE_N0_MASTER_DATA_UI)) as N0MasterDataUi;
  }

  if (locale === "pt") {
    return getStaticN0MasterDataUi(locale);
  }

  return MASTER_DATA_UI_TRANSLATIONS[normalizeUiLocale(locale)] ?? getStaticN0MasterDataUi("en");
}
