/** The id of each page's main landmark; the skip link jumps here. */
export const MAIN_CONTENT_ID = "conteudo";

/** First focusable element of the app shell: lets keyboard users jump past the top bar and the plant navigation. */
export function SkipLink({ label }: { label: string }) {
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      data-no-translate
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-[var(--surface)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--text-strong)] focus:shadow-lg focus:outline-2 focus:outline-offset-2 focus:outline-[var(--primary)]"
    >
      {label}
    </a>
  );
}
