import type { Metadata } from "next";
import { isAllPlantsScope } from "@/lib/plant-scope";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { getUiDictionary, type UiDictionary } from "@/lib/ui-language";

type UiLocale = Awaited<ReturnType<typeof getServerUiLocale>>;

// Page titles. The root layout's template appends " · MAx Safety". The locale comes from the
// ehs_locale cookie, which the secure layout keeps in step with the user's language
// (UiLanguageRuntime), so a title costs no extra session or database read.

/** generateMetadata for a page outside the plant scope, titled from the UI dictionary. */
export function pageMetadata(resolveTitle: (ui: UiDictionary, locale: UiLocale) => string) {
  return async function generateMetadata(): Promise<Metadata> {
    const locale = await getServerUiLocale();
    return { title: resolveTitle(getUiDictionary(locale), locale) };
  };
}

/** generateMetadata for a plant page: "Module · PLANT" (or the translated "All plants"). */
export function plantPageMetadata(moduleKey: keyof UiDictionary["modules"]) {
  return async function generateMetadata({ params }: { params: Promise<{ plant: string }> }): Promise<Metadata> {
    const [{ plant }, locale] = await Promise.all([params, getServerUiLocale()]);
    const ui = getUiDictionary(locale);
    const plantLabel = isAllPlantsScope(plant) ? ui.shell.allPlants : plant.toUpperCase();
    return { title: `${ui.modules[moduleKey]} · ${plantLabel}` };
  };
}

/** Root titles; in the demo instance every tab title starts with "DEMO · " (spec §2). */
export function rootMetadata(demoMode: boolean): Metadata {
  const prefix = demoMode ? "DEMO · " : "";
  return {
    title: { default: `${prefix}MAx Safety`, template: `${prefix}%s · MAx Safety` },
    description: "EHS multi-plant management MVP",
  };
}
