const pt = {
  settings: "Definições",
  logout: "Terminar sessão",
  loggingOut: "A terminar sessão...",
  logoutError: "Falha ao terminar sessão. Atualize a página e tente novamente.",
  restartTourError: "Não foi possível reiniciar a visita guiada.",
  resetDemo: "Reiniciar demo",
  resettingDemo: "A reiniciar a demo...",
  resetDemoConfirm: "Reiniciar a demo? Todos os dados de demonstração voltam ao estado inicial.",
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
  resetDemoConfirm: "Reset the demo? All demo data returns to its initial state.",
  resetDemoError: "Could not reset the demo.",
};

// Portuguese for "pt"; English for every other language.
export function getUserMenuUi(locale: string): UserMenuUi {
  return locale === "pt" ? pt : en;
}
