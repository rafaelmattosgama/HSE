import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  riskTheme: { findMany: vi.fn(), update: vi.fn() },
  injuryType: { findMany: vi.fn(), update: vi.fn() },
  masterDataTranslation: { upsert: vi.fn(), updateMany: vi.fn() },
  systemParameter: { findFirst: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { DEFAULT_INJURY_TYPES, LEGACY_PT_INJURY_TYPES } from "@/lib/defaults/injury-types";
import {
  DEFAULT_PROFESSIONAL_RISKS,
  DEFAULT_PROFESSIONAL_RISK_LEGACY_PT_NAMES,
} from "@/lib/defaults/professional-risks";
import { getLocalizedInjuryTypeName } from "@/lib/public-report";
import { migrateDefaultCatalogsToEnglish } from "@/lib/services/default-catalogs-english";
import { generalCatalogKey } from "@/lib/services/general-settings-service";
import { hashMasterDataSource } from "@/lib/services/master-data-translation-service";

// Pre-change derivation of the codes, computed from the Portuguese names.
const LEGACY_GROUPS: Array<[string, string[]]> = [
  ["MEC", ["Esmagamento", "Corte por máquina", "Aprisionamento entre equipamentos", "Aprisionamento de mãos/dedos", "Arrastamento por partes móveis", "Projeção de partículas", "Rotura de ferramenta", "Falta de proteção de máquina", "Batida contra objetos fixos", "Batida contra objetos móveis", "Desabamento de carga", "Queda de objetos", "Queda de materiais", "Colapso de estruturas", "Contacto com superfícies quentes"]],
  ["ELE", ["Choque elétrico", "Fuga de ar comprimido"]],
  ["CHE", ["Derrame químico", "Inalação de vapores", "Contacto com substâncias químicas", "Exposição a gases", "Exposição a fumos", "Exposição a poeiras", "Atmosfera perigosa", "Queimadura química"]],
  ["ERG", ["Postura inadequada", "Movimentação manual de cargas", "Sobrecarga física", "Fadiga física", "Exposição a vibrações", "Risco ergonómico"]],
  ["ENV", ["Pavimento escorregadio", "Pavimento irregular", "Falha de iluminação", "Ventilação insuficiente", "Temperaturas extremas", "Stress térmico", "Exposição a ruído elevado", "Visibilidade reduzida", "Queda ao mesmo nível"]],
  ["WAC", ["Trabalhos em altura", "Trabalhos a quente", "Trabalhos em espaço confinado", "Soldadura / radiação UV", "Utilização incorreta de EPI", "Utilização de ferramenta defeituosa", "Trânsito industrial", "Choque com veículos industriais", "Atropelamento por empilhador"]],
  ["FEX", ["Incêndio", "Explosão", "Queimadura termica"]],
  ["BIO", ["Risco biológico", "Risco psicossocial"]],
];
const expectedLegacy = LEGACY_GROUPS.flatMap(([prefix, items]) =>
  [...items].sort((a, b) => a.localeCompare(b)).map((name, i) => ({ code: `PR-${prefix}-${String(i + 1).padStart(3, "0")}`, name })),
);

describe("English default catalogs", () => {
  it("keeps every professional-risk code and exposes the legacy Portuguese names", () => {
    expect(DEFAULT_PROFESSIONAL_RISKS).toHaveLength(54);
    expect(DEFAULT_PROFESSIONAL_RISKS.map((r) => r.code)).toEqual(expectedLegacy.map((r) => r.code));
    for (const row of expectedLegacy) expect(DEFAULT_PROFESSIONAL_RISK_LEGACY_PT_NAMES[row.code]).toBe(row.name);
    expect(DEFAULT_PROFESSIONAL_RISKS.find((r) => r.code === "PR-BIO-001")?.name).toBe("Biological risk");
    expect(new Set(DEFAULT_PROFESSIONAL_RISKS.map((r) => r.name)).size).toBe(54);
    for (const risk of DEFAULT_PROFESSIONAL_RISKS) expect(Object.keys(risk).sort()).toEqual(["category", "code", "name"]);
  });

  it("has 59 unique English injury types aligned with the static Portuguese translations", () => {
    expect(DEFAULT_INJURY_TYPES).toHaveLength(59);
    expect(new Set(DEFAULT_INJURY_TYPES).size).toBe(59);
    expect(LEGACY_PT_INJURY_TYPES).toHaveLength(59);
    DEFAULT_INJURY_TYPES.forEach((en, index) => {
      const code = `IT${String(index + 1).padStart(2, "0")}`;
      expect(getLocalizedInjuryTypeName({ code, name: en }, "pt")).toBe(LEGACY_PT_INJURY_TYPES[index]);
      expect(getLocalizedInjuryTypeName({ code: `PL01-IT-${String(index + 1).padStart(3, "0")}`, name: en }, "pt")).toBe(LEGACY_PT_INJURY_TYPES[index]);
      expect(getLocalizedInjuryTypeName({ code, name: en }, "en")).toBe(en);
    });
  });
});

describe("migrateDefaultCatalogsToEnglish", () => {
  const upserts = () => db.masterDataTranslation.upsert.mock.calls.map((c) => c[0]);

  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation(async (callback: (tx: typeof db) => unknown) => callback(db));
    db.riskTheme.findMany.mockResolvedValue([]);
    db.injuryType.findMany.mockResolvedValue([]);
    db.systemParameter.findFirst.mockResolvedValue(null);
  });

  it("renames only untouched Portuguese risks and writes the translations", async () => {
    db.riskTheme.findMany.mockResolvedValue([
      { id: "r1", code: "PR-BIO-001", name: "Risco biológico" },
      { id: "r2", code: "PR-BIO-002", name: "Risco psicossocial (custom)" },
      { id: "r3", code: "CUSTOM-1", name: "Risco biológico" },
    ]);
    const summary = await migrateDefaultCatalogsToEnglish({ apply: true });
    expect(summary).toMatchObject({ risksRenamed: 1, skippedCustomized: 1 });
    expect(db.riskTheme.update).toHaveBeenCalledTimes(1);
    expect(db.riskTheme.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { name: "Biological risk", sourceLanguage: "en" } });
    const hash = hashMasterDataSource("Biological risk");
    const [pt, en] = upserts();
    expect(pt.where.entityType_entityId_field_locale).toMatchObject({ entityId: "r1", field: "NAME", locale: "pt" });
    expect(pt.update).toMatchObject({ value: "Risco biológico", status: "COMPLETED", isManual: true, sourceHash: hash, attempts: 0, lastError: null });
    expect(en.update).toMatchObject({ value: "Biological risk", status: "COMPLETED", isManual: false, sourceHash: hash });
    expect(db.masterDataTranslation.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ entityId: "r1", field: "NAME", locale: { notIn: ["pt", "en"] }, status: "COMPLETED", value: { not: null } }),
      data: { sourceHash: hash },
    });
  });

  it("renames injury types by code in both code formats and skips customized names", async () => {
    db.injuryType.findMany.mockResolvedValue([
      { id: "i1", code: "IT07", name: LEGACY_PT_INJURY_TYPES[6] },
      { id: "i2", code: "PL01-IT-007", name: LEGACY_PT_INJURY_TYPES[6] },
      { id: "i3", code: "IT08", name: "Fratura (custom)" },
      { id: "i4", code: "IT08", name: LEGACY_PT_INJURY_TYPES[6] },
      { id: "i5", code: "OTHER", name: LEGACY_PT_INJURY_TYPES[0] },
    ]);
    const summary = await migrateDefaultCatalogsToEnglish({ apply: true });
    expect(summary).toMatchObject({ injuryTypesRenamed: 2, skippedCustomized: 2 });
    expect(db.injuryType.update.mock.calls.map((c) => c[0])).toEqual([
      { where: { id: "i1" }, data: { name: "Abrasion / graze" } },
      { where: { id: "i2" }, data: { name: "Abrasion / graze" } },
    ]);
  });

  it("neither renames nor counts names identical in both languages (Hematoma)", async () => {
    expect(LEGACY_PT_INJURY_TYPES[5]).toBe("Hematoma");
    db.injuryType.findMany.mockResolvedValue([{ id: "h1", code: "IT06", name: "Hematoma" }]);
    const summary = await migrateDefaultCatalogsToEnglish({ apply: true });
    expect(summary).toMatchObject({ injuryTypesRenamed: 0, skippedCustomized: 0 });
    expect(db.injuryType.update).not.toHaveBeenCalled();
  });

  it("rewrites general catalogs only when something changed", async () => {
    const stored = {
      [generalCatalogKey("riskTheme")]: [
        { id: "PR-BIO-001", code: "PR-BIO-001", name: "Risco biológico", category: "X", isActive: true },
        { id: "PR-BIO-002", code: "PR-BIO-002", name: "Custom", category: "X", isActive: true },
      ],
      [generalCatalogKey("injuryType")]: [{ id: "IT01", code: "IT01", name: "Contusion (bruise)", category: "General", isActive: true }],
    };
    db.systemParameter.findFirst.mockImplementation(async ({ where }: { where: { key: string } }) => ({ id: where.key, valueJson: stored[where.key] }));
    const summary = await migrateDefaultCatalogsToEnglish({ apply: true });
    expect(summary).toMatchObject({ generalRiskItemsRenamed: 1, generalInjuryItemsRenamed: 0 });
    expect(db.systemParameter.update).toHaveBeenCalledTimes(1);
    const call = db.systemParameter.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: generalCatalogKey("riskTheme") });
    expect(call.data.valueJson[0]).toMatchObject({ name: "Biological risk", category: "X" });
    expect(call.data.valueJson[1].name).toBe("Custom");
  });

  it("writes nothing on dry-run but still counts", async () => {
    db.riskTheme.findMany.mockResolvedValue([{ id: "r1", code: "PR-BIO-001", name: "Risco biológico" }]);
    db.injuryType.findMany.mockResolvedValue([{ id: "i1", code: "IT01", name: LEGACY_PT_INJURY_TYPES[0] }]);
    db.systemParameter.findFirst.mockResolvedValue({ id: "p", valueJson: [{ code: "IT01", name: LEGACY_PT_INJURY_TYPES[0] }] });
    const summary = await migrateDefaultCatalogsToEnglish({ apply: false });
    expect(summary).toMatchObject({ risksRenamed: 1, injuryTypesRenamed: 1 });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.riskTheme.update).not.toHaveBeenCalled();
    expect(db.injuryType.update).not.toHaveBeenCalled();
    expect(db.masterDataTranslation.upsert).not.toHaveBeenCalled();
    expect(db.systemParameter.update).not.toHaveBeenCalled();
  });

  it("is idempotent: already English data yields zero changes", async () => {
    db.riskTheme.findMany.mockResolvedValue([{ id: "r1", code: "PR-BIO-001", name: "Biological risk" }]);
    db.injuryType.findMany.mockResolvedValue([{ id: "i1", code: "IT01", name: "Contusion (bruise)" }]);
    db.systemParameter.findFirst.mockResolvedValue({ id: "p", valueJson: [{ code: "IT01", name: "Contusion (bruise)" }] });
    expect(await migrateDefaultCatalogsToEnglish({ apply: true })).toEqual({
      risksRenamed: 0, injuryTypesRenamed: 0, generalRiskItemsRenamed: 0, generalInjuryItemsRenamed: 0, skippedCustomized: 0,
    });
    expect(db.riskTheme.update).not.toHaveBeenCalled();
    expect(db.injuryType.update).not.toHaveBeenCalled();
    expect(db.systemParameter.update).not.toHaveBeenCalled();
  });
});
