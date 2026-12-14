import { Languages } from "lucide-react";
import type { MachineTranslationItem } from "@/lib/services/machine-translation";
import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";

const COPY: Record<UiLocale, { title: string; note: string }> = {
  en: { title: "Machine translation", note: "Read only. The form below keeps the original text, which is what gets saved." },
  pt: { title: "Tradução automática", note: "Apenas para leitura. O formulário abaixo mantém o texto original, que é o que fica gravado." },
  it: { title: "Traduzione automatica", note: "Solo lettura. Il modulo qui sotto mantiene il testo originale, che è quello che viene salvato." },
  pl: { title: "Tłumaczenie maszynowe", note: "Tylko do odczytu. Formularz poniżej zachowuje oryginalny tekst i to on jest zapisywany." },
  de: { title: "Maschinelle Übersetzung", note: "Nur zur Ansicht. Das Formular unten behält den Originaltext, der gespeichert wird." },
  ro: { title: "Traducere automată", note: "Doar pentru citire. Formularul de mai jos păstrează textul original, care este cel salvat." },
  fr: { title: "Traduction automatique", note: "Lecture seule. Le formulaire ci-dessous conserve le texte original, qui est celui enregistré." },
};

// Read-only view of a record's free text translated into the viewer's language.
// Rendered outside the form so a save never overwrites the original text.
export function MachineTranslationPanel({ items, locale }: { items: MachineTranslationItem[]; locale: string }) {
  if (items.length === 0) return null;
  const copy = COPY[normalizeUiLocale(locale)];

  return (
    <section data-no-translate data-testid="machine-translation" className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-slate-700">
      <div className="flex items-center gap-2">
        <Languages className="h-4 w-4 text-sky-700" aria-hidden="true" />
        <h3 className="font-semibold text-sky-900">{copy.title}</h3>
      </div>
      <p className="mt-1 text-xs text-slate-500">{copy.note}</p>
      <dl className="mt-3 space-y-3">
        {items.map((item, index) => (
          <div key={`${item.label}-${index}`}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</dt>
            <dd className="mt-0.5 whitespace-pre-line text-slate-900">{item.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
