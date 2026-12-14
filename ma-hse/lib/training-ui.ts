import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";

const en = {
  editTraining: "Edit training", delete: "Delete", deleteConfirm: "Delete this training record? This action cannot be undone.",
  trainerName: "Trainer name", selectFromList: "Select from list",
  module: "Training / Competences", training: "Training", competences: "Competences", overview: "Overview",
  add: "+ Add training", date: "Date", topic: "Training topic", type: "Training type", duration: "Duration (HH:MM)",
  trainee: "Trainee", trainers: "Trainers", select: "Select…", manual: "Enter a name manually", selectWorker: "Select a worker",
  workerSearch: "Search worker", addTrainer: "Add trainer", remove: "Remove", save: "Save", cancel: "Cancel", saving: "Saving…",
  allTopics: "All topics", allTypes: "All training types", year: "Year", noRecords: "No training records match these filters.",
  noTopics: "No active training topics. Define the training topics in Admin before adding a record.", admin: "Open Admin",
  catalog: "Training topics", newTopic: "Add topic", edit: "Edit", active: "Active", inactive: "Inactive", status: "Status", actions: "Actions",
  deactivate: "Deactivate", activate: "Activate", catalogHelp: "Topics available in the Training form. Deactivating a topic preserves its history.",
  hours: "Training hours", previous: "Previous year", comparison: "Change vs. previous year", noComparison: "No hours in the previous year",
  perWorker: "Training hours / worker", workers: "active plant workers", share: "% of training records", noData: "No data",
  indicators: "Plant indicators", indicatorHelp: "Annual totals for the plant. Topic and type filters apply to the table only.",
  error: "Unable to save. Check the fields and try again.", duplicate: "A topic with this name already exists.",
  unavailableTopic: "This topic is no longer available. Refresh the page.", unavailableWorker: "A selected worker is no longer active in this plant. Refresh the page.",
  trainerRequired: "Select at least one trainer.", traineeRequired: "Select one worker or enter the trainee's name.",
  durationHint: "Hours and minutes, for example 02:30.", personalRecords: "The table shows your training records.",
};
export type TrainingUi = typeof en;
const pt: TrainingUi = {
  editTraining: "Editar formação", delete: "Eliminar", deleteConfirm: "Eliminar este registo de formação? Esta ação não pode ser anulada.",
  trainerName: "Nome do formador", selectFromList: "Selecionar da lista",
  module: "Formação / Competências", training: "Formação", competences: "Competências", overview: "Visão geral",
  add: "+ Adicionar formação", date: "Data", topic: "Tema de Formação", type: "Tipo Formação", duration: "Carga Horária (HH:MM)",
  trainee: "Formandos", trainers: "Formador", select: "Selecionar…", manual: "Escrever nome manualmente", selectWorker: "Selecionar trabalhador",
  workerSearch: "Pesquisar trabalhador", addTrainer: "Adicionar formando", remove: "Remover", save: "Guardar", cancel: "Cancelar", saving: "A guardar…",
  allTopics: "Todos os temas", allTypes: "Todos os tipos de formação", year: "Ano", noRecords: "Sem formações para os filtros selecionados.",
  noTopics: "Sem temas de formação ativos. Defina a lista de temas em Admin antes de adicionar uma formação.", admin: "Abrir Admin",
  catalog: "Temas de Formação", newTopic: "Adicionar tema", edit: "Editar", active: "Ativo", inactive: "Inativo", status: "Estado", actions: "Ações",
  deactivate: "Desativar", activate: "Ativar", catalogHelp: "Temas disponíveis no formulário de Formação. A desativação de um tema preserva o histórico.",
  hours: "Total de horas de formação", previous: "Ano anterior", comparison: "Variação face ao ano anterior", noComparison: "Sem horas no ano anterior",
  perWorker: "Horas de formação / trabalhador", workers: "trabalhadores ativos da planta", share: "% dos registos de formação", noData: "Sem dados",
  indicators: "Indicadores da planta", indicatorHelp: "Totais anuais da planta. Os filtros de tema e tipo aplicam-se apenas à tabela.",
  error: "Não foi possível guardar. Verifique os campos e tente novamente.", duplicate: "Já existe um tema com este nome.",
  unavailableTopic: "Este tema já não está disponível. Atualize a página.", unavailableWorker: "Um trabalhador selecionado já não está ativo nesta planta. Atualize a página.",
  trainerRequired: "Selecione um formador.", traineeRequired: "Selecione pelo menos um formando.",
  durationHint: "Horas e minutos, por exemplo 02:30.", personalRecords: "A tabela apresenta as suas formações.",
};

const it: TrainingUi = {
  editTraining: "Modifica formazione", delete: "Elimina", deleteConfirm: "Eliminare questo record di formazione? Questa operazione non può essere annullata.",
  trainerName: "Nome del formatore", selectFromList: "Seleziona dall'elenco",
  module: "Formazione / Competenze", training: "Formazione", competences: "Competenze", overview: "Panoramica",
  add: "+ Aggiungi formazione", date: "Data", topic: "Argomento della formazione", type: "Tipo di formazione", duration: "Durata (HH:MM)",
  trainee: "Partecipante", trainers: "Formatori", select: "Seleziona…", manual: "Inserisci un nome manualmente", selectWorker: "Seleziona un lavoratore",
  workerSearch: "Cerca lavoratore", addTrainer: "Aggiungi formatore", remove: "Rimuovi", save: "Salva", cancel: "Annulla", saving: "Salvataggio…",
  allTopics: "Tutti gli argomenti", allTypes: "Tutti i tipi di formazione", year: "Anno", noRecords: "Nessun record di formazione corrisponde a questi filtri.",
  noTopics: "Nessun argomento di formazione attivo. Definisci gli argomenti di formazione in Admin prima di aggiungere un record.", admin: "Apri Admin",
  catalog: "Argomenti di formazione", newTopic: "Aggiungi argomento", edit: "Modifica", active: "Attivo", inactive: "Inattivo", status: "Stato", actions: "Azioni",
  deactivate: "Disattiva", activate: "Attiva", catalogHelp: "Argomenti disponibili nel modulo Formazione. Disattivare un argomento ne conserva lo storico.",
  hours: "Ore di formazione", previous: "Anno precedente", comparison: "Variazione rispetto all'anno precedente", noComparison: "Nessuna ora nell'anno precedente",
  perWorker: "Ore di formazione / lavoratore", workers: "lavoratori attivi dello stabilimento", share: "% dei record di formazione", noData: "Nessun dato",
  indicators: "Indicatori dello stabilimento", indicatorHelp: "Totali annuali dello stabilimento. I filtri per argomento e tipo si applicano solo alla tabella.",
  error: "Impossibile salvare. Controlla i campi e riprova.", duplicate: "Esiste già un argomento con questo nome.",
  unavailableTopic: "Questo argomento non è più disponibile. Aggiorna la pagina.", unavailableWorker: "Un lavoratore selezionato non è più attivo in questo stabilimento. Aggiorna la pagina.",
  trainerRequired: "Seleziona almeno un formatore.", traineeRequired: "Seleziona un lavoratore o inserisci il nome del partecipante.",
  durationHint: "Ore e minuti, ad esempio 02:30.", personalRecords: "La tabella mostra i tuoi record di formazione.",
};

const pl: TrainingUi = {
  editTraining: "Edytuj szkolenie", delete: "Usuń", deleteConfirm: "Usunąć ten zapis szkolenia? Tej operacji nie można cofnąć.",
  trainerName: "Imię i nazwisko trenera", selectFromList: "Wybierz z listy",
  module: "Szkolenia / Kompetencje", training: "Szkolenia", competences: "Kompetencje", overview: "Przegląd",
  add: "+ Dodaj szkolenie", date: "Data", topic: "Temat szkolenia", type: "Rodzaj szkolenia", duration: "Czas trwania (GG:MM)",
  trainee: "Uczestnik szkolenia", trainers: "Trenerzy", select: "Wybierz…", manual: "Wpisz imię i nazwisko ręcznie", selectWorker: "Wybierz pracownika",
  workerSearch: "Szukaj pracownika", addTrainer: "Dodaj trenera", remove: "Usuń", save: "Zapisz", cancel: "Anuluj", saving: "Zapisywanie…",
  allTopics: "Wszystkie tematy", allTypes: "Wszystkie rodzaje szkoleń", year: "Rok", noRecords: "Żadne zapisy szkoleń nie pasują do tych filtrów.",
  noTopics: "Brak aktywnych tematów szkoleń. Zdefiniuj tematy szkoleń w Admin przed dodaniem zapisu.", admin: "Otwórz Admin",
  catalog: "Tematy szkoleń", newTopic: "Dodaj temat", edit: "Edytuj", active: "Aktywny", inactive: "Nieaktywny", status: "Status", actions: "Działania",
  deactivate: "Dezaktywuj", activate: "Aktywuj", catalogHelp: "Tematy dostępne w formularzu szkolenia. Dezaktywacja tematu zachowuje jego historię.",
  hours: "Godziny szkoleń", previous: "Poprzedni rok", comparison: "Zmiana względem poprzedniego roku", noComparison: "Brak godzin w poprzednim roku",
  perWorker: "Godziny szkoleń / pracownik", workers: "aktywnych pracowników zakładu", share: "% zapisów szkoleń", noData: "Brak danych",
  indicators: "Wskaźniki zakładu", indicatorHelp: "Sumy roczne dla zakładu. Filtry tematu i rodzaju dotyczą tylko tabeli.",
  error: "Nie można zapisać. Sprawdź pola i spróbuj ponownie.", duplicate: "Temat o tej nazwie już istnieje.",
  unavailableTopic: "Ten temat nie jest już dostępny. Odśwież stronę.", unavailableWorker: "Wybrany pracownik nie jest już aktywny w tym zakładzie. Odśwież stronę.",
  trainerRequired: "Wybierz co najmniej jednego trenera.", traineeRequired: "Wybierz jednego pracownika lub wpisz imię i nazwisko uczestnika.",
  durationHint: "Godziny i minuty, na przykład 02:30.", personalRecords: "Tabela pokazuje Twoje zapisy szkoleń.",
};

const de: TrainingUi = {
  editTraining: "Schulung bearbeiten", delete: "Löschen", deleteConfirm: "Diesen Schulungseintrag löschen? Dies kann nicht rückgängig gemacht werden.",
  trainerName: "Name des Trainers", selectFromList: "Aus Liste auswählen",
  module: "Schulung / Kompetenzen", training: "Schulung", competences: "Kompetenzen", overview: "Übersicht",
  add: "+ Schulung hinzufügen", date: "Datum", topic: "Schulungsthema", type: "Schulungsart", duration: "Dauer (HH:MM)",
  trainee: "Teilnehmer", trainers: "Trainer", select: "Auswählen…", manual: "Namen manuell eingeben", selectWorker: "Mitarbeiter auswählen",
  workerSearch: "Mitarbeiter suchen", addTrainer: "Trainer hinzufügen", remove: "Entfernen", save: "Speichern", cancel: "Abbrechen", saving: "Wird gespeichert…",
  allTopics: "Alle Themen", allTypes: "Alle Schulungsarten", year: "Jahr", noRecords: "Keine Schulungseinträge entsprechen diesen Filtern.",
  noTopics: "Keine aktiven Schulungsthemen. Legen Sie die Schulungsthemen in Admin an, bevor Sie einen Eintrag hinzufügen.", admin: "Admin öffnen",
  catalog: "Schulungsthemen", newTopic: "Thema hinzufügen", edit: "Bearbeiten", active: "Aktiv", inactive: "Inaktiv", status: "Status", actions: "Aktionen",
  deactivate: "Deaktivieren", activate: "Aktivieren", catalogHelp: "Im Schulungsformular verfügbare Themen. Beim Deaktivieren eines Themas bleibt seine Historie erhalten.",
  hours: "Schulungsstunden", previous: "Vorjahr", comparison: "Veränderung ggü. Vorjahr", noComparison: "Keine Stunden im Vorjahr",
  perWorker: "Schulungsstunden / Mitarbeiter", workers: "aktive Mitarbeiter des Werks", share: "% der Schulungseinträge", noData: "Keine Daten",
  indicators: "Werkskennzahlen", indicatorHelp: "Jahressummen des Werks. Die Filter für Thema und Art gelten nur für die Tabelle.",
  error: "Speichern nicht möglich. Prüfen Sie die Felder und versuchen Sie es erneut.", duplicate: "Ein Thema mit diesem Namen existiert bereits.",
  unavailableTopic: "Dieses Thema ist nicht mehr verfügbar. Aktualisieren Sie die Seite.", unavailableWorker: "Ein ausgewählter Mitarbeiter ist in diesem Werk nicht mehr aktiv. Aktualisieren Sie die Seite.",
  trainerRequired: "Wählen Sie mindestens einen Trainer aus.", traineeRequired: "Wählen Sie einen Mitarbeiter aus oder geben Sie den Namen des Teilnehmers ein.",
  durationHint: "Stunden und Minuten, zum Beispiel 02:30.", personalRecords: "Die Tabelle zeigt Ihre Schulungseinträge.",
};

const ro: TrainingUi = {
  editTraining: "Editează formarea", delete: "Șterge", deleteConfirm: "Ștergi această înregistrare de formare? Această operațiune nu poate fi anulată.",
  trainerName: "Numele formatorului", selectFromList: "Selectează din listă",
  module: "Formare / Competențe", training: "Formare", competences: "Competențe", overview: "Prezentare generală",
  add: "+ Adaugă formare", date: "Data", topic: "Tema formării", type: "Tipul formării", duration: "Durată (HH:MM)",
  trainee: "Cursant", trainers: "Formatori", select: "Selectează…", manual: "Introdu un nume manual", selectWorker: "Selectează un lucrător",
  workerSearch: "Caută lucrător", addTrainer: "Adaugă formator", remove: "Elimină", save: "Salvează", cancel: "Anulează", saving: "Se salvează…",
  allTopics: "Toate temele", allTypes: "Toate tipurile de formare", year: "An", noRecords: "Nicio înregistrare de formare nu corespunde acestor filtre.",
  noTopics: "Nu există teme de formare active. Definește temele de formare în Admin înainte de a adăuga o înregistrare.", admin: "Deschide Admin",
  catalog: "Teme de formare", newTopic: "Adaugă temă", edit: "Editează", active: "Activă", inactive: "Inactivă", status: "Stare", actions: "Acțiuni",
  deactivate: "Dezactivează", activate: "Activează", catalogHelp: "Temele disponibile în formularul de formare. Dezactivarea unei teme păstrează istoricul acesteia.",
  hours: "Ore de formare", previous: "Anul anterior", comparison: "Variație față de anul anterior", noComparison: "Nicio oră în anul anterior",
  perWorker: "Ore de formare / lucrător", workers: "lucrători activi ai fabricii", share: "% din înregistrările de formare", noData: "Fără date",
  indicators: "Indicatorii fabricii", indicatorHelp: "Totaluri anuale pentru fabrică. Filtrele de temă și tip se aplică doar tabelului.",
  error: "Nu s-a putut salva. Verifică câmpurile și încearcă din nou.", duplicate: "Există deja o temă cu acest nume.",
  unavailableTopic: "Această temă nu mai este disponibilă. Reîmprospătează pagina.", unavailableWorker: "Un lucrător selectat nu mai este activ în această fabrică. Reîmprospătează pagina.",
  trainerRequired: "Selectează cel puțin un formator.", traineeRequired: "Selectează un lucrător sau introdu numele cursantului.",
  durationHint: "Ore și minute, de exemplu 02:30.", personalRecords: "Tabelul afișează înregistrările tale de formare.",
};

const fr: TrainingUi = {
  editTraining: "Modifier la formation", delete: "Supprimer", deleteConfirm: "Supprimer cet enregistrement de formation ? Cette opération est irréversible.",
  trainerName: "Nom du formateur", selectFromList: "Sélectionner dans la liste",
  module: "Formation / Compétences", training: "Formation", competences: "Compétences", overview: "Vue d'ensemble",
  add: "+ Ajouter une formation", date: "Date", topic: "Thème de formation", type: "Type de formation", duration: "Durée (HH:MM)",
  trainee: "Stagiaire", trainers: "Formateurs", select: "Sélectionner…", manual: "Saisir un nom manuellement", selectWorker: "Sélectionner un collaborateur",
  workerSearch: "Rechercher un collaborateur", addTrainer: "Ajouter un formateur", remove: "Retirer", save: "Enregistrer", cancel: "Annuler", saving: "Enregistrement…",
  allTopics: "Tous les thèmes", allTypes: "Tous les types de formation", year: "Année", noRecords: "Aucun enregistrement de formation ne correspond à ces filtres.",
  noTopics: "Aucun thème de formation actif. Définissez les thèmes de formation dans Admin avant d'ajouter un enregistrement.", admin: "Ouvrir Admin",
  catalog: "Thèmes de formation", newTopic: "Ajouter un thème", edit: "Modifier", active: "Actif", inactive: "Inactif", status: "Statut", actions: "Actions",
  deactivate: "Désactiver", activate: "Activer", catalogHelp: "Thèmes disponibles dans le formulaire de formation. Désactiver un thème conserve son historique.",
  hours: "Heures de formation", previous: "Année précédente", comparison: "Variation par rapport à l'année précédente", noComparison: "Aucune heure l'année précédente",
  perWorker: "Heures de formation / collaborateur", workers: "collaborateurs actifs de l'usine", share: "% des enregistrements de formation", noData: "Aucune donnée",
  indicators: "Indicateurs de l'usine", indicatorHelp: "Totaux annuels de l'usine. Les filtres de thème et de type s'appliquent uniquement au tableau.",
  error: "Impossible d'enregistrer. Vérifiez les champs et réessayez.", duplicate: "Un thème portant ce nom existe déjà.",
  unavailableTopic: "Ce thème n'est plus disponible. Actualisez la page.", unavailableWorker: "Un collaborateur sélectionné n'est plus actif dans cette usine. Actualisez la page.",
  trainerRequired: "Sélectionnez au moins un formateur.", traineeRequired: "Sélectionnez un collaborateur ou saisissez le nom du stagiaire.",
  durationHint: "Heures et minutes, par exemple 02:30.", personalRecords: "Le tableau affiche vos enregistrements de formation.",
};

const DICTIONARIES: Record<UiLocale, TrainingUi> = { en, pt, it, pl, de, ro, fr };

export const TRAINING_MODULE_NAMES: Record<string, string> = {
  pt: pt.module, en: en.module, it: it.module, pl: pl.module, de: de.module, ro: ro.module, fr: fr.module,
};

export function getTrainingUi(locale: string): TrainingUi {
  return DICTIONARIES[normalizeUiLocale(locale)];
}

export function trainingErrorMessage(code: string | undefined, ui: TrainingUi) {
  if (code === "TRAINING_TOPIC_DUPLICATE") return ui.duplicate;
  if (code === "TRAINING_TOPIC_UNAVAILABLE") return ui.unavailableTopic;
  if (code === "TRAINING_WORKER_UNAVAILABLE") return ui.unavailableWorker;
  return ui.error;
}
