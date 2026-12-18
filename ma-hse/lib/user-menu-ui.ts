import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";

const pt = {
  settings: "Definições",
  logout: "Terminar sessão",
  loggingOut: "A terminar sessão...",
  logoutError: "Falha ao terminar sessão. Atualize a página e tente novamente.",
  restartTourError: "Não foi possível reiniciar a visita guiada.",
  resetDemo: "Reiniciar demo",
  resettingDemo: "A reiniciar a demo...",
  resetDemoError: "Não foi possível reiniciar a demo.",
};

export type UserMenuUi = typeof pt;

const en: UserMenuUi = {
  settings: "Settings",
  logout: "Sign out",
  loggingOut: "Signing out...",
  logoutError: "Could not sign out. Refresh the page and try again.",
  restartTourError: "Could not restart the guided tour.",
  resetDemo: "Reset demo",
  resettingDemo: "Resetting the demo...",
  resetDemoError: "Could not reset the demo.",
};

const it: UserMenuUi = {
  settings: "Impostazioni",
  logout: "Esci",
  loggingOut: "Disconnessione...",
  logoutError: "Impossibile uscire. Aggiorna la pagina e riprova.",
  restartTourError: "Impossibile riavviare il tour guidato.",
  resetDemo: "Ripristina demo",
  resettingDemo: "Ripristino della demo...",
  resetDemoError: "Impossibile ripristinare la demo.",
};

const pl: UserMenuUi = {
  settings: "Ustawienia",
  logout: "Wyloguj",
  loggingOut: "Wylogowywanie...",
  logoutError: "Nie udało się wylogować. Odśwież stronę i spróbuj ponownie.",
  restartTourError: "Nie udało się ponownie uruchomić przewodnika.",
  resetDemo: "Resetuj demo",
  resettingDemo: "Resetowanie demo...",
  resetDemoError: "Nie udało się zresetować demo.",
};

const de: UserMenuUi = {
  settings: "Einstellungen",
  logout: "Abmelden",
  loggingOut: "Abmeldung läuft…",
  logoutError: "Abmeldung nicht möglich. Aktualisieren Sie die Seite und versuchen Sie es erneut.",
  restartTourError: "Die geführte Tour konnte nicht neu gestartet werden.",
  resetDemo: "Demo zurücksetzen",
  resettingDemo: "Demo wird zurückgesetzt…",
  resetDemoError: "Die Demo konnte nicht zurückgesetzt werden.",
};

const ro: UserMenuUi = {
  settings: "Setări",
  logout: "Deconectare",
  loggingOut: "Se deconectează...",
  logoutError: "Deconectarea nu a reușit. Reîmprospătează pagina și încearcă din nou.",
  restartTourError: "Turul ghidat nu a putut fi repornit.",
  resetDemo: "Resetează demo-ul",
  resettingDemo: "Se resetează demo-ul...",
  resetDemoError: "Demo-ul nu a putut fi resetat.",
};

const fr: UserMenuUi = {
  settings: "Paramètres",
  logout: "Se déconnecter",
  loggingOut: "Déconnexion…",
  logoutError: "Impossible de se déconnecter. Actualisez la page et réessayez.",
  restartTourError: "Impossible de relancer la visite guidée.",
  resetDemo: "Réinitialiser la démo",
  resettingDemo: "Réinitialisation de la démo…",
  resetDemoError: "Impossible de réinitialiser la démo.",
};

const DICTIONARIES: Record<UiLocale, UserMenuUi> = { en, pt, it, pl, de, ro, fr };

// Portuguese for "pt"; English for every other language.
export function getUserMenuUi(locale: string): UserMenuUi {
  return DICTIONARIES[normalizeUiLocale(locale)];
}
