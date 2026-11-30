const pt = {
  eyebrow: "Dashboard de Segurança",
  title: "Importar KPI históricos",
  help: "Selecione um .xlsx até 10 MB com a folha KPI_Import. A validação cria uma pré-visualização auditável e não altera os KPI.",
  file: "Ficheiro Excel",
  validating: "A validar...",
  preview: "Pré-visualizar",
  previewError: "Não foi possível validar o ficheiro.",
  commitError: "Não foi possível concluir a importação.",
  result: (batchId: string, imported: number, skipped: number, errors: number) =>
    `Lote ${batchId}: ${imported} importadas, ${skipped} ignoradas, ${errors} erros.`,
  warnings: "Avisos",
  row: "Linha",
  key: "Chave",
  status: "Estado",
  frequency: "Frequência",
  gravity: "Gravidade",
  messages: "Mensagens",
  batchId: "ID do lote",
  openBatch: "Abrir detalhe auditável do lote",
  skipExisting: "Ignorar existentes",
  replaceExisting: "Substituir existentes",
  importing: "A importar...",
  confirm: "Confirmar importação",
};

export type KpiImportUi = typeof pt;

const en: KpiImportUi = {
  eyebrow: "Safety dashboard",
  title: "Import historical KPIs",
  help: "Select an .xlsx file up to 10 MB with the KPI_Import sheet. Validation creates an auditable preview and does not change the KPIs.",
  file: "Excel file",
  validating: "Validating...",
  preview: "Preview",
  previewError: "Could not validate the file.",
  commitError: "Could not complete the import.",
  result: (batchId: string, imported: number, skipped: number, errors: number) =>
    `Batch ${batchId}: ${imported} imported, ${skipped} skipped, ${errors} errors.`,
  warnings: "Warnings",
  row: "Row",
  key: "Key",
  status: "Status",
  frequency: "Frequency",
  gravity: "Severity",
  messages: "Messages",
  batchId: "Batch ID",
  openBatch: "Open the auditable batch detail",
  skipExisting: "Skip existing",
  replaceExisting: "Replace existing",
  importing: "Importing...",
  confirm: "Confirm import",
};

// Portuguese for "pt"; English for every other language.
export function getKpiImportUi(locale: string): KpiImportUi {
  return locale === "pt" ? pt : en;
}
