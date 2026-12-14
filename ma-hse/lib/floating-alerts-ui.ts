import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";
import type { SifPsifResult } from "@/lib/sewo-sif-psif";

// Floating alerts and alert dialogs shown on every secure page (actions, S-EWO approvals,
// safety communications, plant alerts), in the 7 UI languages. Kept small on purpose:
// these components are in the bundle of every secure page.
type FloatingAlertsUi = {
  sewoPending: string;
  plant: string;
  type: string;
  status: string;
  sifPsif: Record<SifPsifResult, string>;
  sifPriority: (classification: string) => string;
  openValidation: string;
  closeSewoAlert: string;
  close: string;
  safetyCommunicationAlerts: string;
  openCommunication: string;
  openAction: string;
  markRead: string;
  markAlertRead: string;
  markActionAlertRead: string;
  markAllRead: string;
  updating: string;
  updateFailed: string;
  updateActionFailed: string;
  generatedAt: string;
  moreAlerts: (count: number) => string;
  alerts: string;
  openSewo: string;
  open: string;
  closing: string;
  closeAlerts: string;
  closeFailed: string;
};

export type { FloatingAlertsUi };

const en: FloatingAlertsUi = {
  sewoPending: "S-EWO pending approval",
  plant: "Plant",
  type: "Type",
  status: "Status",
  sifPsif: { SIF: "SIF", PSIF: "PSIF", NO_PSIF: "No PSIF", PENDING: "Pending" },
  sifPriority: (classification) => `${classification} classification: validation priority.`,
  openValidation: "Open validation",
  closeSewoAlert: "Close S-EWO alert",
  close: "Close",
  safetyCommunicationAlerts: "Safety communication alerts",
  openCommunication: "Open communication",
  openAction: "Open action",
  markRead: "Mark as read",
  markAlertRead: "Mark alert as read",
  markActionAlertRead: "Mark action alert as read",
  markAllRead: "Mark all as read",
  updating: "Updating...",
  updateFailed: "Failed to update alerts",
  updateActionFailed: "Failed to update action alerts",
  generatedAt: "Generated at",
  moreAlerts: (count) => (count === 1 ? "+1 more alert" : `+${count} more alerts`),
  alerts: "Alerts",
  openSewo: "Open S-EWO",
  open: "Open",
  closing: "Closing...",
  closeAlerts: "Close alerts",
  closeFailed: "Failed to close alerts",
};

const pt: FloatingAlertsUi = {
  sewoPending: "S-EWO pendente de aprovação",
  plant: "Planta",
  type: "Tipo",
  status: "Estado",
  sifPsif: { SIF: "SIF", PSIF: "PSIF", NO_PSIF: "Sem PSIF", PENDING: "Pendente" },
  sifPriority: (classification) => `Classificação ${classification} com prioridade de validação.`,
  openValidation: "Abrir validação",
  closeSewoAlert: "Fechar alerta S-EWO",
  close: "Fechar",
  safetyCommunicationAlerts: "Alertas de comunicações de segurança",
  openCommunication: "Abrir comunicação",
  openAction: "Abrir ação",
  markRead: "Marcar como lido",
  markAlertRead: "Marcar alerta como lido",
  markActionAlertRead: "Marcar alerta de ação como lido",
  markAllRead: "Marcar todos como lidos",
  updating: "A atualizar...",
  updateFailed: "Falha ao atualizar os alertas",
  updateActionFailed: "Falha ao atualizar os alertas de ações",
  generatedAt: "Gerado em",
  moreAlerts: (count) => (count === 1 ? "+1 outro alerta" : `+${count} outros alertas`),
  alerts: "Alertas",
  openSewo: "Abrir S-EWO",
  open: "Abrir",
  closing: "A fechar...",
  closeAlerts: "Fechar alertas",
  closeFailed: "Falha ao fechar os alertas",
};

const it: FloatingAlertsUi = {
  sewoPending: "S-EWO in attesa di approvazione",
  plant: "Stabilimento",
  type: "Tipo",
  status: "Stato",
  sifPsif: { SIF: "SIF", PSIF: "PSIF", NO_PSIF: "Nessun PSIF", PENDING: "In sospeso" },
  sifPriority: (classification) => `Classificazione ${classification}: validazione prioritaria.`,
  openValidation: "Apri validazione",
  closeSewoAlert: "Chiudi avviso S-EWO",
  close: "Chiudi",
  safetyCommunicationAlerts: "Avvisi di comunicazioni di sicurezza",
  openCommunication: "Apri comunicazione",
  openAction: "Apri azione",
  markRead: "Segna come letto",
  markAlertRead: "Segna l'avviso come letto",
  markActionAlertRead: "Segna l'avviso dell'azione come letto",
  markAllRead: "Segna tutti come letti",
  updating: "Aggiornamento...",
  updateFailed: "Impossibile aggiornare gli avvisi",
  updateActionFailed: "Impossibile aggiornare gli avvisi delle azioni",
  generatedAt: "Generato il",
  moreAlerts: (count) => (count === 1 ? "+1 altro avviso" : `+${count} altri avvisi`),
  alerts: "Avvisi",
  openSewo: "Apri S-EWO",
  open: "Apri",
  closing: "Chiusura...",
  closeAlerts: "Chiudi avvisi",
  closeFailed: "Impossibile chiudere gli avvisi",
};

function polishMoreAlerts(count: number) {
  if (count === 1) return "+1 inny alert";
  const lastDigit = count % 10;
  const lastTwo = count % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14) ? `+${count} inne alerty` : `+${count} innych alertów`;
}

const pl: FloatingAlertsUi = {
  sewoPending: "S-EWO oczekuje na zatwierdzenie",
  plant: "Zakład",
  type: "Typ",
  status: "Status",
  sifPsif: { SIF: "SIF", PSIF: "PSIF", NO_PSIF: "Brak PSIF", PENDING: "Oczekuje" },
  sifPriority: (classification) => `Klasyfikacja ${classification}: priorytet walidacji.`,
  openValidation: "Otwórz walidację",
  closeSewoAlert: "Zamknij alert S-EWO",
  close: "Zamknij",
  safetyCommunicationAlerts: "Alerty zgłoszeń bezpieczeństwa",
  openCommunication: "Otwórz zgłoszenie",
  openAction: "Otwórz działanie",
  markRead: "Oznacz jako przeczytane",
  markAlertRead: "Oznacz alert jako przeczytany",
  markActionAlertRead: "Oznacz alert działania jako przeczytany",
  markAllRead: "Oznacz wszystkie jako przeczytane",
  updating: "Aktualizowanie...",
  updateFailed: "Nie udało się zaktualizować alertów",
  updateActionFailed: "Nie udało się zaktualizować alertów działań",
  generatedAt: "Wygenerowano",
  moreAlerts: polishMoreAlerts,
  alerts: "Alerty",
  openSewo: "Otwórz S-EWO",
  open: "Otwórz",
  closing: "Zamykanie...",
  closeAlerts: "Zamknij alerty",
  closeFailed: "Nie udało się zamknąć alertów",
};

const de: FloatingAlertsUi = {
  sewoPending: "S-EWO wartet auf Freigabe",
  plant: "Werk",
  type: "Typ",
  status: "Status",
  sifPsif: { SIF: "SIF", PSIF: "PSIF", NO_PSIF: "Kein PSIF", PENDING: "Ausstehend" },
  sifPriority: (classification) => `${classification}-Klassifizierung: vorrangige Validierung.`,
  openValidation: "Validierung öffnen",
  closeSewoAlert: "S-EWO-Benachrichtigung schließen",
  close: "Schließen",
  safetyCommunicationAlerts: "Benachrichtigungen zu Sicherheitsmeldungen",
  openCommunication: "Meldung öffnen",
  openAction: "Maßnahme öffnen",
  markRead: "Als gelesen markieren",
  markAlertRead: "Benachrichtigung als gelesen markieren",
  markActionAlertRead: "Maßnahmen-Benachrichtigung als gelesen markieren",
  markAllRead: "Alle als gelesen markieren",
  updating: "Wird aktualisiert...",
  updateFailed: "Benachrichtigungen konnten nicht aktualisiert werden",
  updateActionFailed: "Maßnahmen-Benachrichtigungen konnten nicht aktualisiert werden",
  generatedAt: "Erstellt am",
  moreAlerts: (count) => (count === 1 ? "+1 weitere Benachrichtigung" : `+${count} weitere Benachrichtigungen`),
  alerts: "Benachrichtigungen",
  openSewo: "S-EWO öffnen",
  open: "Öffnen",
  closing: "Wird geschlossen...",
  closeAlerts: "Benachrichtigungen schließen",
  closeFailed: "Benachrichtigungen konnten nicht geschlossen werden",
};

function romanianMoreAlerts(count: number) {
  if (count === 1) return "+1 altă alertă";
  const lastTwo = count % 100;
  return lastTwo === 0 || lastTwo >= 20 ? `+${count} de alte alerte` : `+${count} alte alerte`;
}

const ro: FloatingAlertsUi = {
  sewoPending: "S-EWO în așteptarea aprobării",
  plant: "Fabrica",
  type: "Tip",
  status: "Stare",
  sifPsif: { SIF: "SIF", PSIF: "PSIF", NO_PSIF: "Fără PSIF", PENDING: "În așteptare" },
  sifPriority: (classification) => `Clasificare ${classification}: validare prioritară.`,
  openValidation: "Deschide validarea",
  closeSewoAlert: "Închide alerta S-EWO",
  close: "Închide",
  safetyCommunicationAlerts: "Alerte pentru comunicările de siguranță",
  openCommunication: "Deschide comunicarea",
  openAction: "Deschide acțiunea",
  markRead: "Marchează ca citit",
  markAlertRead: "Marchează alerta ca citită",
  markActionAlertRead: "Marchează alerta acțiunii ca citită",
  markAllRead: "Marchează toate ca citite",
  updating: "Se actualizează...",
  updateFailed: "Alertele nu au putut fi actualizate",
  updateActionFailed: "Alertele acțiunilor nu au putut fi actualizate",
  generatedAt: "Generat la",
  moreAlerts: romanianMoreAlerts,
  alerts: "Alerte",
  openSewo: "Deschide S-EWO",
  open: "Deschide",
  closing: "Se închide...",
  closeAlerts: "Închide alertele",
  closeFailed: "Alertele nu au putut fi închise",
};

const fr: FloatingAlertsUi = {
  sewoPending: "S-EWO en attente d'approbation",
  plant: "Usine",
  type: "Type",
  status: "Statut",
  sifPsif: { SIF: "SIF", PSIF: "PSIF", NO_PSIF: "Pas de PSIF", PENDING: "En attente" },
  sifPriority: (classification) => `Classification ${classification} : validation prioritaire.`,
  openValidation: "Ouvrir la validation",
  closeSewoAlert: "Fermer l'alerte S-EWO",
  close: "Fermer",
  safetyCommunicationAlerts: "Alertes de communications de sécurité",
  openCommunication: "Ouvrir la communication",
  openAction: "Ouvrir l'action",
  markRead: "Marquer comme lu",
  markAlertRead: "Marquer l'alerte comme lue",
  markActionAlertRead: "Marquer l'alerte d'action comme lue",
  markAllRead: "Marquer tout comme lu",
  updating: "Mise à jour...",
  updateFailed: "Impossible de mettre à jour les alertes",
  updateActionFailed: "Impossible de mettre à jour les alertes d'actions",
  generatedAt: "Généré le",
  moreAlerts: (count) => (count === 1 ? "+1 autre alerte" : `+${count} autres alertes`),
  alerts: "Alertes",
  openSewo: "Ouvrir la S-EWO",
  open: "Ouvrir",
  closing: "Fermeture...",
  closeAlerts: "Fermer les alertes",
  closeFailed: "Impossible de fermer les alertes",
};

export const FLOATING_ALERTS_UI: Record<UiLocale, FloatingAlertsUi> = { en, pt, it, pl, de, ro, fr };

export function getFloatingAlertsUi(locale: string | null | undefined): FloatingAlertsUi {
  return FLOATING_ALERTS_UI[normalizeUiLocale(locale)];
}
