import { SafetyKpiHistorySource, SafetyKpiImportBatchStatus, SafetyKpiImportRowStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  parseWorkbook: vi.fn(),
  plantFindMany: vi.fn(),
  historyFindMany: vi.fn(),
  historyFindUnique: vi.fn(),
  historyCreate: vi.fn(),
  historyUpdate: vi.fn(),
  batchCreate: vi.fn(),
  batchFindUnique: vi.fn(),
  txBatchFindUnique: vi.fn(),
  batchUpdate: vi.fn(),
  rowUpdate: vi.fn(),
  executeRaw: vi.fn(),
  transaction: vi.fn(),
  writeAuditLog: vi.fn(),
  inputFindMany: vi.fn(),
  communicationFindMany: vi.fn(),
}));

vi.mock("@/lib/safety-kpi-history/excel", () => ({ parseSafetyKpiWorkbook: mocks.parseWorkbook }));
vi.mock("@/lib/audit", () => ({ buildDiff: vi.fn(() => ({ changed: true })), writeAuditLog: mocks.writeAuditLog }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    plant: { findMany: mocks.plantFindMany },
    safetyKpiHistory: { findMany: mocks.historyFindMany },
    plantMonthlyInput: { findMany: mocks.inputFindMany },
    communication: { findMany: mocks.communicationFindMany },
    safetyKpiImportBatch: { create: mocks.batchCreate, findUnique: mocks.batchFindUnique },
    $transaction: mocks.transaction,
  },
}));

import { SafetyKpiHistoryService } from "@/lib/safety-kpi-history/service";

const normalized = {
  plantCode: "maap", year: 2026, month: 1, hoursWorked: "18000", employees: 121,
  accidents: 0, lostDays: "0", seriousInjury: 0, minorInjury: 0, firstAids: 1,
  nearMiss: 2, unsafeCondition: 10, unsafeAct: 20, sourceFrequencyRate: null,
  sourceGravityRate: null, source: SafetyKpiHistorySource.HISTORICAL_IMPORT, notes: null,
};
const roles = [{ role: "N3_SAFETY" as const, plantCode: "MAAP" }];

describe("SafetyKpiHistoryService import workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.plantFindMany.mockResolvedValue([{ id: "plant-1", code: "MAAP" }]);
    mocks.historyFindMany.mockResolvedValue([]);
    mocks.batchCreate.mockResolvedValue({ id: "batch-1" });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
      $executeRaw: mocks.executeRaw,
      safetyKpiHistory: { findUnique: mocks.historyFindUnique, create: mocks.historyCreate, update: mocks.historyUpdate },
      safetyKpiImportRow: { update: mocks.rowUpdate },
      safetyKpiImportBatch: { findUnique: mocks.txBatchFindUnique, update: mocks.batchUpdate },
    }));
  });

  it("creates only an auditable preview batch and does not write canonical KPI records", async () => {
    mocks.parseWorkbook.mockResolvedValue([{ rowNumber: 2, recordKey: "MAAP|2026-01", raw: { Plant: "MAAP" }, normalized, calculated: { frequencyRate: "0", gravityRate: "0" }, errors: [], warnings: [], duplicateFile: false }]);

    const result = await SafetyKpiHistoryService.preview({ bytes: new Uint8Array([1, 2, 3]), fileName: "history.xlsx", userId: "user-1", roles });

    expect(result.summary).toMatchObject({ total: 1, validNew: 1, invalid: 0 });
    expect(mocks.batchCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ totalRows: 1, validRows: 1 }) }));
    expect(mocks.historyCreate).not.toHaveBeenCalled();
    expect(mocks.historyUpdate).not.toHaveBeenCalled();
  });

  it("marks an existing database key without treating it as a new import", async () => {
    mocks.parseWorkbook.mockResolvedValue([{ rowNumber: 2, recordKey: "MAAP|2026-01", raw: { Plant: "MAAP" }, normalized, calculated: { frequencyRate: "0", gravityRate: "0" }, errors: [], warnings: [], duplicateFile: false }]);
    mocks.historyFindMany.mockResolvedValue([{ plantId: "plant-1", year: 2026, month: 1 }]);

    const result = await SafetyKpiHistoryService.preview({ bytes: new Uint8Array([1]), fileName: "history.xlsx", userId: "user-1", roles });

    expect(result.summary).toMatchObject({ validNew: 0, existingDb: 1, invalid: 0 });
    expect(result.rows[0].status).toBe(SafetyKpiImportRowStatus.EXISTS_DB);
    expect(mocks.batchCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ totalRows: 1, validRows: 1, errorRows: 0 }) }));
  });

  it("commits once and makes a repeated commit idempotent", async () => {
    const previewBatch = {
      id: "batch-1", createdById: "user-1", plantId: "plant-1", status: SafetyKpiImportBatchStatus.PREVIEWED,
      importedRows: 0, skippedRows: 0, errorRows: 0,
      rows: [{ id: "row-1", rowNumber: 2, status: SafetyKpiImportRowStatus.NEW, normalizedData: normalized, messages: { errors: [], warnings: [], calculated: { frequencyRate: "0", gravityRate: "0" } } }],
    };
    mocks.batchFindUnique
      .mockResolvedValueOnce(previewBatch)
      .mockResolvedValueOnce({ ...previewBatch, status: SafetyKpiImportBatchStatus.IMPORTED, importedRows: 1 });
    mocks.txBatchFindUnique.mockResolvedValue({ status: SafetyKpiImportBatchStatus.PREVIEWED, importedRows: 0, skippedRows: 0, errorRows: 0 });
    mocks.historyFindUnique.mockResolvedValue(null);
    mocks.historyCreate.mockResolvedValue({ id: "history-1" });

    const first = await SafetyKpiHistoryService.commit({ batchId: "batch-1", strategy: "SKIP", userId: "user-1", roles });
    const repeated = await SafetyKpiHistoryService.commit({ batchId: "batch-1", strategy: "SKIP", userId: "user-1", roles });

    expect(first).toMatchObject({ status: SafetyKpiImportBatchStatus.IMPORTED, imported: 1, idempotent: false });
    expect(repeated).toMatchObject({ status: SafetyKpiImportBatchStatus.IMPORTED, imported: 1, idempotent: true });
    expect(mocks.historyCreate).toHaveBeenCalledTimes(1);
    expect(mocks.batchUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ importedRows: 1, skippedRows: 0 }) }));
    expect(mocks.writeAuditLog).toHaveBeenCalledTimes(1);
  });

  it("rechecks the batch under a transaction lock to close concurrent commit races", async () => {
    const previewBatch = {
      id: "batch-1", createdById: "user-1", plantId: "plant-1", status: SafetyKpiImportBatchStatus.PREVIEWED,
      importedRows: 0, skippedRows: 0, errorRows: 0,
      rows: [{ id: "row-1", rowNumber: 2, status: SafetyKpiImportRowStatus.NEW, normalizedData: normalized, messages: null }],
    };
    mocks.batchFindUnique.mockResolvedValue(previewBatch);
    mocks.txBatchFindUnique.mockResolvedValue({ status: SafetyKpiImportBatchStatus.IMPORTED, importedRows: 1, skippedRows: 0, errorRows: 0 });

    const result = await SafetyKpiHistoryService.commit({ batchId: "batch-1", strategy: "SKIP", userId: "user-1", roles });

    expect(result).toMatchObject({ status: SafetyKpiImportBatchStatus.IMPORTED, imported: 1, idempotent: true });
    expect(mocks.historyCreate).not.toHaveBeenCalled();
    expect(mocks.batchUpdate).not.toHaveBeenCalled();
  });
});

describe("SafetyKpiHistoryService live rows", () => {
  it("counts an accident without classification as first aid, not as accident or lost days", async () => {
    mocks.historyFindMany.mockResolvedValue([]);
    mocks.inputFindMany.mockResolvedValue([]);
    mocks.communicationFindMany.mockResolvedValue([
      { eventDatetime: new Date("2026-03-10T12:00:00Z"), type: "ACCIDENT", classification: null, lostDays: null },
      { eventDatetime: new Date("2026-03-11T12:00:00Z"), type: "ACCIDENT", classification: "MINOR", lostDays: 3 },
    ]);
    const result = await SafetyKpiHistoryService.getPlantYear("plant-1", "MAAP", 2026);
    const march = result.months.find(row => row.month === 3);
    expect(march).toMatchObject({ source: "LIVE", accidents: 1, firstAids: 1, minorInjury: 1, lostDays: "3" });
  });

  it("keeps imported history when a monthly input has no hours or workers (e.g. environment data only)", async () => {
    mocks.historyFindMany.mockResolvedValue([
      { year: 2026, month: 4, hoursWorked: { toString: () => "16880" }, employees: 123, accidents: 0, lostDays: { toString: () => "0" }, seriousInjury: 0, minorInjury: 0, firstAids: 2, nearMiss: 5, unsafeCondition: 7, unsafeAct: 9 },
      { year: 2026, month: 5, hoursWorked: { toString: () => "17000" }, employees: 124, accidents: 0, lostDays: { toString: () => "0" }, seriousInjury: 0, minorInjury: 0, firstAids: 1, nearMiss: 3, unsafeCondition: 4, unsafeAct: 6 },
    ]);
    mocks.inputFindMany.mockResolvedValue([
      { year: 2026, month: 4, hoursWorked: null, workerCount: null },
      { year: 2026, month: 5, hoursWorked: { isZero: () => true, toString: () => "0" }, workerCount: null },
    ]);
    mocks.communicationFindMany.mockResolvedValue([]);

    const result = await SafetyKpiHistoryService.getPlantYear("plant-1", "MAPT", 2026);

    expect(result.months.find(row => row.month === 4)).toMatchObject({ source: "HISTORICAL", hoursWorked: "16880", employees: 123, firstAids: 2, nearMiss: 5, unsafeCondition: 7, unsafeAct: 9 });
    expect(result.months.find(row => row.month === 5)).toMatchObject({ source: "HISTORICAL", hoursWorked: "17000", firstAids: 1, nearMiss: 3, unsafeCondition: 4, unsafeAct: 6 });
    expect(result.annual).toMatchObject({ firstAids: 3, nearMiss: 8, unsafeCondition: 11, unsafeAct: 15 });
  });
});
