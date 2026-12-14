import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";

// Texts of the corporate reports page, in the 7 UI languages. `form` holds only strings, so the
// server page can hand it to the client generator form as a prop.

export type CorporateReportFormLabels = {
  reportType: string;
  reportScope: string;
  factory: string;
  selectFactory: string;
  periodStart: string;
  periodEnd: string;
  submit: string;
  scopeGlobal: string;
  scopeFactory: string;
  typeLabels: { WEEKLY_DIGEST: string; MONTHLY: string; ANNUAL: string };
};

export type CorporateReportsUi = {
  title: string;
  back: string;
  generated: string;
  errors: Record<"forbidden" | "invalid-input" | "missing-factory" | "invalid-period", string>;
  errorFallback: string;
  generateTitle: string;
  columns: { code: string; type: string; scope: string; factory: string; status: string; period: string; created: string; completed: string; recipients: string; pdf: string };
  periodRange: (start: string, end: string) => string;
  selectedFactory: string;
  allFactories: string;
  empty: string;
  form: CorporateReportFormLabels;
};

const en: CorporateReportsUi = {
  title: "Corporate Reports",
  back: "Back to corporate dashboard",
  generated: "Report generated and shared automatically with the configured recipients.",
  errors: {
    forbidden: "Report generation requires N1 Corporate access or N3 Safety access to the selected factory.",
    "invalid-input": "Report type, report scope, period start and period end are required.",
    "missing-factory": "Factory is required when Report Scope is Factory.",
    "invalid-period": "Period start must be before or equal to period end.",
  },
  errorFallback: "Unable to generate the report. Please review the selected inputs.",
  generateTitle: "Generate Corporate Report",
  columns: { code: "Code", type: "Type", scope: "Scope", factory: "Factory", status: "Status", period: "Period", created: "Created", completed: "Completed", recipients: "Recipients", pdf: "PDF" },
  periodRange: (start, end) => `${start} to ${end}`,
  selectedFactory: "Selected factory",
  allFactories: "All factories",
  empty: "No corporate reports have been generated yet.",
  form: {
    reportType: "Report type",
    reportScope: "Report scope",
    factory: "Factory",
    selectFactory: "Select factory",
    periodStart: "Period start",
    periodEnd: "Period end",
    submit: "Generate and share",
    scopeGlobal: "Global",
    scopeFactory: "Factory",
    typeLabels: { WEEKLY_DIGEST: "Weekly digest", MONTHLY: "Monthly", ANNUAL: "Annual" },
  },
};

const pt: CorporateReportsUi = {
  title: "Relatórios corporativos",
  back: "Voltar ao painel corporativo",
  generated: "Relatório gerado e partilhado automaticamente com os destinatários configurados.",
  errors: {
    forbidden: "A geração de relatórios requer acesso N1 Corporativo ou N3 Segurança à planta selecionada.",
    "invalid-input": "O tipo de relatório, o âmbito e as datas de início e fim do período são obrigatórios.",
    "missing-factory": "Selecione a planta quando o âmbito é Planta.",
    "invalid-period": "O início do período tem de ser anterior ou igual ao fim.",
  },
  errorFallback: "Não foi possível gerar o relatório. Reveja os dados selecionados.",
  generateTitle: "Gerar relatório corporativo",
  columns: { code: "Código", type: "Tipo", scope: "Âmbito", factory: "Planta", status: "Estado", period: "Período", created: "Criado", completed: "Concluído", recipients: "Destinatários", pdf: "PDF" },
  periodRange: (start, end) => `${start} a ${end}`,
  selectedFactory: "Planta selecionada",
  allFactories: "Todas as plantas",
  empty: "Ainda não foram gerados relatórios corporativos.",
  form: {
    reportType: "Tipo de relatório",
    reportScope: "Âmbito do relatório",
    factory: "Planta",
    selectFactory: "Selecione a planta",
    periodStart: "Início do período",
    periodEnd: "Fim do período",
    submit: "Gerar e partilhar",
    scopeGlobal: "Global",
    scopeFactory: "Planta",
    typeLabels: { WEEKLY_DIGEST: "Resumo semanal", MONTHLY: "Mensal", ANNUAL: "Anual" },
  },
};

const it: CorporateReportsUi = {
  title: "Report aziendali",
  back: "Torna alla dashboard aziendale",
  generated: "Report generato e condiviso automaticamente con i destinatari configurati.",
  errors: {
    forbidden: "La generazione dei report richiede l'accesso N1 Corporate o N3 Sicurezza allo stabilimento selezionato.",
    "invalid-input": "Tipo di report, ambito, inizio e fine del periodo sono obbligatori.",
    "missing-factory": "Seleziona lo stabilimento quando l'ambito è Stabilimento.",
    "invalid-period": "L'inizio del periodo deve essere precedente o uguale alla fine.",
  },
  errorFallback: "Impossibile generare il report. Verifica i dati selezionati.",
  generateTitle: "Genera report aziendale",
  columns: { code: "Codice", type: "Tipo", scope: "Ambito", factory: "Stabilimento", status: "Stato", period: "Periodo", created: "Creato", completed: "Completato", recipients: "Destinatari", pdf: "PDF" },
  periodRange: (start, end) => `dal ${start} al ${end}`,
  selectedFactory: "Stabilimento selezionato",
  allFactories: "Tutti gli stabilimenti",
  empty: "Nessun report aziendale è stato ancora generato.",
  form: {
    reportType: "Tipo di report",
    reportScope: "Ambito del report",
    factory: "Stabilimento",
    selectFactory: "Seleziona stabilimento",
    periodStart: "Inizio periodo",
    periodEnd: "Fine periodo",
    submit: "Genera e condividi",
    scopeGlobal: "Globale",
    scopeFactory: "Stabilimento",
    typeLabels: { WEEKLY_DIGEST: "Riepilogo settimanale", MONTHLY: "Mensile", ANNUAL: "Annuale" },
  },
};

const pl: CorporateReportsUi = {
  title: "Raporty korporacyjne",
  back: "Wróć do panelu korporacyjnego",
  generated: "Raport został wygenerowany i automatycznie udostępniony skonfigurowanym odbiorcom.",
  errors: {
    forbidden: "Generowanie raportów wymaga dostępu N1 (korporacyjnego) lub N3 (BHP) do wybranego zakładu.",
    "invalid-input": "Typ raportu, zakres oraz początek i koniec okresu są wymagane.",
    "missing-factory": "Wybierz zakład, gdy zakres raportu to Zakład.",
    "invalid-period": "Początek okresu musi być wcześniejszy niż koniec lub mu równy.",
  },
  errorFallback: "Nie udało się wygenerować raportu. Sprawdź wybrane dane.",
  generateTitle: "Generuj raport korporacyjny",
  columns: { code: "Kod", type: "Typ", scope: "Zakres", factory: "Zakład", status: "Status", period: "Okres", created: "Utworzono", completed: "Zakończono", recipients: "Odbiorcy", pdf: "PDF" },
  periodRange: (start, end) => `${start} – ${end}`,
  selectedFactory: "Wybrany zakład",
  allFactories: "Wszystkie zakłady",
  empty: "Nie wygenerowano jeszcze żadnych raportów korporacyjnych.",
  form: {
    reportType: "Typ raportu",
    reportScope: "Zakres raportu",
    factory: "Zakład",
    selectFactory: "Wybierz zakład",
    periodStart: "Początek okresu",
    periodEnd: "Koniec okresu",
    submit: "Generuj i udostępnij",
    scopeGlobal: "Globalny",
    scopeFactory: "Zakład",
    typeLabels: { WEEKLY_DIGEST: "Podsumowanie tygodniowe", MONTHLY: "Miesięczny", ANNUAL: "Roczny" },
  },
};

const de: CorporateReportsUi = {
  title: "Konzernberichte",
  back: "Zurück zum Konzern-Dashboard",
  generated: "Bericht erstellt und automatisch an die konfigurierten Empfänger verteilt.",
  errors: {
    forbidden: "Für die Berichtserstellung ist N1-Konzernzugriff oder N3-Sicherheitszugriff auf das ausgewählte Werk erforderlich.",
    "invalid-input": "Berichtstyp, Umfang sowie Beginn und Ende des Zeitraums sind erforderlich.",
    "missing-factory": "Wählen Sie ein Werk, wenn der Berichtsumfang „Werk“ ist.",
    "invalid-period": "Der Beginn des Zeitraums muss vor dem Ende liegen oder ihm entsprechen.",
  },
  errorFallback: "Der Bericht konnte nicht erstellt werden. Bitte prüfen Sie die Eingaben.",
  generateTitle: "Konzernbericht erstellen",
  columns: { code: "Code", type: "Typ", scope: "Umfang", factory: "Werk", status: "Status", period: "Zeitraum", created: "Erstellt", completed: "Abgeschlossen", recipients: "Empfänger", pdf: "PDF" },
  periodRange: (start, end) => `${start} bis ${end}`,
  selectedFactory: "Ausgewähltes Werk",
  allFactories: "Alle Werke",
  empty: "Es wurden noch keine Konzernberichte erstellt.",
  form: {
    reportType: "Berichtstyp",
    reportScope: "Berichtsumfang",
    factory: "Werk",
    selectFactory: "Werk auswählen",
    periodStart: "Beginn des Zeitraums",
    periodEnd: "Ende des Zeitraums",
    submit: "Erstellen und teilen",
    scopeGlobal: "Global",
    scopeFactory: "Werk",
    typeLabels: { WEEKLY_DIGEST: "Wochenübersicht", MONTHLY: "Monatlich", ANNUAL: "Jährlich" },
  },
};

const ro: CorporateReportsUi = {
  title: "Rapoarte corporative",
  back: "Înapoi la panoul corporativ",
  generated: "Raportul a fost generat și trimis automat destinatarilor configurați.",
  errors: {
    forbidden: "Generarea rapoartelor necesită acces N1 Corporativ sau N3 Siguranță la fabrica selectată.",
    "invalid-input": "Tipul raportului, domeniul și începutul și sfârșitul perioadei sunt obligatorii.",
    "missing-factory": "Selectează fabrica atunci când domeniul raportului este Fabrică.",
    "invalid-period": "Începutul perioadei trebuie să fie înainte de sfârșit sau egal cu acesta.",
  },
  errorFallback: "Nu s-a putut genera raportul. Verifică datele selectate.",
  generateTitle: "Generează raport corporativ",
  columns: { code: "Cod", type: "Tip", scope: "Domeniu", factory: "Fabrică", status: "Stare", period: "Perioadă", created: "Creat", completed: "Finalizat", recipients: "Destinatari", pdf: "PDF" },
  periodRange: (start, end) => `${start} – ${end}`,
  selectedFactory: "Fabrica selectată",
  allFactories: "Toate fabricile",
  empty: "Nu a fost generat încă niciun raport corporativ.",
  form: {
    reportType: "Tip raport",
    reportScope: "Domeniul raportului",
    factory: "Fabrică",
    selectFactory: "Selectează fabrica",
    periodStart: "Începutul perioadei",
    periodEnd: "Sfârșitul perioadei",
    submit: "Generează și trimite",
    scopeGlobal: "Global",
    scopeFactory: "Fabrică",
    typeLabels: { WEEKLY_DIGEST: "Rezumat săptămânal", MONTHLY: "Lunar", ANNUAL: "Anual" },
  },
};

const fr: CorporateReportsUi = {
  title: "Rapports groupe",
  back: "Retour au tableau de bord groupe",
  generated: "Rapport généré et partagé automatiquement avec les destinataires configurés.",
  errors: {
    forbidden: "La génération de rapports nécessite un accès N1 Groupe ou N3 Sécurité à l'usine sélectionnée.",
    "invalid-input": "Le type de rapport, le périmètre ainsi que le début et la fin de la période sont obligatoires.",
    "missing-factory": "Sélectionnez l'usine lorsque le périmètre du rapport est Usine.",
    "invalid-period": "Le début de la période doit être antérieur ou égal à sa fin.",
  },
  errorFallback: "Impossible de générer le rapport. Vérifiez les données sélectionnées.",
  generateTitle: "Générer un rapport groupe",
  columns: { code: "Code", type: "Type", scope: "Périmètre", factory: "Usine", status: "Statut", period: "Période", created: "Créé", completed: "Terminé", recipients: "Destinataires", pdf: "PDF" },
  periodRange: (start, end) => `du ${start} au ${end}`,
  selectedFactory: "Usine sélectionnée",
  allFactories: "Toutes les usines",
  empty: "Aucun rapport groupe n'a encore été généré.",
  form: {
    reportType: "Type de rapport",
    reportScope: "Périmètre du rapport",
    factory: "Usine",
    selectFactory: "Sélectionnez une usine",
    periodStart: "Début de période",
    periodEnd: "Fin de période",
    submit: "Générer et partager",
    scopeGlobal: "Global",
    scopeFactory: "Usine",
    typeLabels: { WEEKLY_DIGEST: "Synthèse hebdomadaire", MONTHLY: "Mensuel", ANNUAL: "Annuel" },
  },
};

export const CORPORATE_REPORTS_UI: Record<UiLocale, CorporateReportsUi> = { en, pt, it, pl, de, ro, fr };

export function getCorporateReportsUi(locale: string | null | undefined): CorporateReportsUi {
  return CORPORATE_REPORTS_UI[normalizeUiLocale(locale)];
}
