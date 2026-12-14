import { CorporatePlantForm } from "@/components/feature/corporate-plant-form";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-link";
import { pageMetadata } from "@/lib/page-metadata";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { getLocalizedN0MasterDataUi } from "@/lib/services/master-data-ui-localization";
import { getUiDictionary } from "@/lib/ui-language";

export const generateMetadata = pageMetadata((ui) => ui.shell.newPlant);

export default async function NewCorporatePlantPage() {
  const uiLocale = await getServerUiLocale();
  const ui = getUiDictionary(uiLocale);
  const labels = await getLocalizedN0MasterDataUi(uiLocale);
  return (
    <main id={MAIN_CONTENT_ID} className="mx-auto w-full max-w-none px-6 py-6">
      <div className="mb-6 rounded-2xl bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">{ui.shell.newPlant}</h1>
      </div>

      <CorporatePlantForm labels={labels} />
    </main>
  );
}
