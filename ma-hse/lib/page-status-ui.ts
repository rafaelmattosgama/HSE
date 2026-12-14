import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";

// Loading and error states of the plant safety dashboard, in the 7 UI languages.
// Small on purpose: error.tsx is a client component.
type PageStatusUi = {
  loadingDashboard: string;
  dashboardFailed: string;
  retryHint: string;
  tryAgain: string;
};

const PAGE_STATUS_UI: Record<UiLocale, PageStatusUi> = {
  en: {
    loadingDashboard: "Loading safety dashboard",
    dashboardFailed: "The dashboard could not be loaded.",
    retryHint: "Please try again. If the problem continues, contact support.",
    tryAgain: "Try again",
  },
  pt: {
    loadingDashboard: "A carregar o painel de segurança",
    dashboardFailed: "Não foi possível carregar o painel.",
    retryHint: "Tente novamente. Se o problema persistir, contacte o suporte.",
    tryAgain: "Tentar novamente",
  },
  it: {
    loadingDashboard: "Caricamento della dashboard sicurezza",
    dashboardFailed: "Impossibile caricare la dashboard.",
    retryHint: "Riprova. Se il problema persiste, contatta l'assistenza.",
    tryAgain: "Riprova",
  },
  pl: {
    loadingDashboard: "Wczytywanie pulpitu bezpieczeństwa",
    dashboardFailed: "Nie udało się wczytać pulpitu.",
    retryHint: "Spróbuj ponownie. Jeśli problem będzie się powtarzał, skontaktuj się z pomocą techniczną.",
    tryAgain: "Spróbuj ponownie",
  },
  de: {
    loadingDashboard: "Sicherheits-Dashboard wird geladen",
    dashboardFailed: "Das Dashboard konnte nicht geladen werden.",
    retryHint: "Bitte versuchen Sie es erneut. Wenn das Problem weiterhin besteht, wenden Sie sich an den Support.",
    tryAgain: "Erneut versuchen",
  },
  ro: {
    loadingDashboard: "Se încarcă tabloul de bord pentru siguranță",
    dashboardFailed: "Tabloul de bord nu a putut fi încărcat.",
    retryHint: "Încearcă din nou. Dacă problema persistă, contactează asistența.",
    tryAgain: "Încearcă din nou",
  },
  fr: {
    loadingDashboard: "Chargement du tableau de bord sécurité",
    dashboardFailed: "Impossible de charger le tableau de bord.",
    retryHint: "Veuillez réessayer. Si le problème persiste, contactez le support.",
    tryAgain: "Réessayer",
  },
};

export function getPageStatusUi(locale: string | null | undefined): PageStatusUi {
  return PAGE_STATUS_UI[normalizeUiLocale(locale)];
}
