const pt = {
  dateLocale: "pt-PT",
  title: (scope: string) => `Alertas ${scope}`.trim(),
  unreadCount: (count: number) => `${count} por ler`,
  noUnread: "Sem alertas por ler",
  markRead: "Marcar lidas",
  markUnread: "Marcar não lidas",
  updating: "A atualizar...",
  selectAll: "Selecionar todos os alertas",
  all: "Todos",
  date: "Data do alerta",
  text: "Texto do alerta",
  status: "Estado",
  selectAlert: (date: string) => `Selecionar alerta ${date}`,
  unread: "Não lida",
  read: "Lida",
  noAlerts: "Sem alertas recebidos.",
  updated: (count: number) => `${count} alerta(s) atualizado(s).`,
  updateError: "Falha ao atualizar alertas",
  backHome: "Voltar ao ecrã principal",
  buttonLabel: (scope: string, unread: number) => `Alertas ${scope}${unread > 0 ? `, ${unread} por ler` : ""}`,
};

export type AlertsUi = typeof pt;

const en: AlertsUi = {
  dateLocale: "en-GB",
  title: (scope: string) => `Alerts ${scope}`.trim(),
  unreadCount: (count: number) => `${count} unread`,
  noUnread: "No unread alerts",
  markRead: "Mark as read",
  markUnread: "Mark as unread",
  updating: "Updating...",
  selectAll: "Select all alerts",
  all: "All",
  date: "Alert date",
  text: "Alert text",
  status: "Status",
  selectAlert: (date: string) => `Select alert ${date}`,
  unread: "Unread",
  read: "Read",
  noAlerts: "No alerts received.",
  updated: (count: number) => `${count} alert(s) updated.`,
  updateError: "Could not update the alerts",
  backHome: "Back to the main screen",
  buttonLabel: (scope: string, unread: number) => `Alerts ${scope}${unread > 0 ? `, ${unread} unread` : ""}`,
};

// Portuguese for "pt"; English for every other language.
export function getAlertsUi(locale: string): AlertsUi {
  return locale === "pt" ? pt : en;
}
