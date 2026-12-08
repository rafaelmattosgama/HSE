import { ActionCategory, ActionPriority, ActionSourceType, ActionStatus, ActionManualOrigin, CommunicationType, RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const txMock = vi.hoisted(() => ({
  $executeRaw: vi.fn(),
  action: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  actionUpdate: { create: vi.fn(), findUniqueOrThrow: vi.fn() },
  actionEvidenceAttachment: { createMany: vi.fn() },
}));

const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn((callback: (tx: unknown) => unknown) => callback(txMock)),
  action: { findMany: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
  actionUpdate: { create: vi.fn() },
  sEWOActionLink: { findMany: vi.fn() },
  communication: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
  plant: { findUniqueOrThrow: vi.fn() },
  employeeDirectory: { findUnique: vi.fn() },
  riskTheme: { findFirst: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/audit", () => ({ buildDiff: vi.fn(() => ({})), writeAuditLog: vi.fn() }));
vi.mock("@/lib/services/parameter-service", () => ({ getSlaConfig: vi.fn(async () => ({ LOW: 3, MEDIUM: 7, HIGH: 14 })) }));
vi.mock("@/lib/services/action-alert-service", () => ({ ActionAlertService: { sendNewActionAlerts: vi.fn() } }));
vi.mock("@/lib/services/sewo-service", () => ({ SewaService: { syncStatusWithActions: vi.fn() } }));
vi.mock("@/lib/services/notification-service", () => ({ NotificationService: { notify: vi.fn(), notifyPlantRoles: vi.fn() } }));
vi.mock("@/lib/services/repeatability-alert-service", () => ({ RepeatabilityAlertService: { processCommunication: vi.fn() } }));
vi.mock("@/lib/services/safety-communication-alert-service", () => ({ SafetyCommunicationAlertService: {} }));
vi.mock("@/lib/services/record-code-service", () => ({ RecordCodeService: {} }));
vi.mock("@/lib/env", () => ({ env: { APP_URL: "http://localhost:3000" } }));
vi.mock("@/lib/services/communication-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/communication-service")>();
  return { CommunicationService: { ...actual.CommunicationService, syncStatusWithActions: vi.fn() } };
});

import { enqueueActionKnowledgeSync } from "@/lib/services/action-knowledge-queue";
import { ActionService } from "@/lib/services/action-service";
import { CommunicationService } from "@/lib/services/communication-service";

const enqueue = vi.mocked(enqueueActionKnowledgeSync);

const baseAction = {
  id: "act-1",
  plantId: "plant-1",
  status: ActionStatus.OPEN,
  communicationId: null,
  sewoId: null,
  title: "Titulo",
  description: "Descricao",
  ownerUserId: "owner-1",
  priority: ActionPriority.LOW,
  category: ActionCategory.CORRECTIVE,
  level: null,
  dueDate: new Date("2026-12-31T00:00:00Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.action.findUniqueOrThrow.mockResolvedValue(baseAction);
  prismaMock.sEWOActionLink.findMany.mockResolvedValue([]);
});

describe("action knowledge sync requests from ActionService", () => {
  it("create requests a sync for the created action", async () => {
    txMock.action.findFirst.mockResolvedValue(null);
    txMock.action.create.mockResolvedValue({ ...baseAction, id: "act-new", sourceType: ActionSourceType.MANUAL });
    await ActionService.create({
      plantId: "plant-1",
      actorUserId: "user-1",
      payload: {
        sourceType: ActionSourceType.MANUAL,
        manualOrigin: ActionManualOrigin.AUDITS,
        category: ActionCategory.CORRECTIVE,
        priority: ActionPriority.LOW,
        title: "Titulo",
        description: "Descricao",
        ownerUserId: "owner-1",
      },
    } as never);
    expect(enqueue).toHaveBeenCalledWith(["act-new"]);
    // The sync request must happen only after the DB transaction resolved.
    expect(prismaMock.$transaction.mock.invocationCallOrder[0]).toBeLessThan(enqueue.mock.invocationCallOrder[0]);
  });

  it("update requests a sync", async () => {
    prismaMock.action.update.mockResolvedValue({ ...baseAction, title: "Novo" });
    await ActionService.update({
      actionId: "act-1",
      actorUserId: "user-1",
      payload: { title: "Novo", description: "Descricao", ownerUserId: "owner-1", priority: ActionPriority.LOW, category: ActionCategory.CORRECTIVE },
    } as never);
    expect(enqueue).toHaveBeenCalledWith(["act-1"]);
  });

  it("close requests a sync, and closeMany once per action", async () => {
    txMock.actionUpdate.create.mockResolvedValue({ id: "upd-1" });
    txMock.action.update.mockResolvedValue({ ...baseAction, status: ActionStatus.CLOSED });
    await ActionService.close({
      actionId: "act-1",
      actorUserId: "user-1",
      payload: { closureComment: "Feito", closedAt: new Date(), evidence: [] },
    } as never);
    expect(enqueue).toHaveBeenCalledWith(["act-1"]);

    enqueue.mockClear();
    await ActionService.closeMany({
      actorUserId: "user-1",
      payload: { actionIds: ["act-1", "act-2"], closureComment: "Feito", closedAt: new Date(), evidence: [] },
    } as never);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenNthCalledWith(1, ["act-1"]);
    expect(enqueue).toHaveBeenNthCalledWith(2, ["act-2"]);
  });

  it("addFollowUp requests a sync", async () => {
    txMock.actionUpdate.create.mockResolvedValue({ id: "upd-1" });
    txMock.action.update.mockResolvedValue({ ...baseAction, status: ActionStatus.ONGOING });
    txMock.actionUpdate.findUniqueOrThrow.mockResolvedValue({ id: "upd-1" });
    await ActionService.addFollowUp({
      actionId: "act-1",
      actorUserId: "user-1",
      payload: { comment: "Em curso", evidence: [] },
    } as never);
    expect(enqueue).toHaveBeenCalledWith(["act-1"]);
  });

  it("reopen requests a sync", async () => {
    prismaMock.action.findUniqueOrThrow.mockResolvedValue({ ...baseAction, status: ActionStatus.CLOSED });
    txMock.action.update.mockResolvedValue({ ...baseAction, status: ActionStatus.OPEN });
    txMock.actionUpdate.create.mockResolvedValue({ id: "upd-2" });
    await ActionService.reopen({
      actionId: "act-1",
      actorUserId: "user-1",
      payload: { reason: "Reabrir" },
    } as never);
    expect(enqueue).toHaveBeenCalledWith(["act-1"]);
  });
});

describe("action knowledge sync requests from CommunicationService.update", () => {
  const before = {
    id: "comm-1",
    plantId: "plant-1",
    type: CommunicationType.FIRST_AID,
    reporterName: "Reporter",
    description: "Descricao original",
    areaId: "area-1",
    workstationId: "ws-1",
  };

  async function runUpdate(updated: Record<string, unknown>) {
    prismaMock.communication.findUniqueOrThrow.mockResolvedValue(before);
    prismaMock.employeeDirectory.findUnique.mockResolvedValue({ id: "worker-1", name: "Worker", employeeNo: "001" });
    prismaMock.plant.findUniqueOrThrow.mockResolvedValue({ timezone: "UTC" });
    prismaMock.riskTheme.findFirst.mockResolvedValue({ id: "risk-1" });
    prismaMock.communication.update.mockResolvedValue({ ...before, ...updated });
    prismaMock.action.findMany.mockResolvedValue([{ id: "act-1" }, { id: "act-2" }]);
    await CommunicationService.update({
      communicationId: "comm-1",
      actorUserId: "user-1",
      actorRole: RoleCode.N3_SAFETY,
      payload: {
        type: CommunicationType.FIRST_AID,
        eventDatetime: new Date("2026-01-15T10:00:00Z"),
        reporterName: "Reporter",
        targetEmployeeId: "worker-1",
        riskThemeId: "risk-1",
        description: "Descricao",
        bodyPartId: "body-part-1",
        injuryTypeId: "injury-type-1",
        isFatal: false,
      },
    } as never);
  }

  it.each([
    ["description", { description: "Descricao nova" }],
    ["areaId", { areaId: "area-2" }],
    ["workstationId", { workstationId: null }],
    ["type", { type: CommunicationType.NEAR_MISS }],
  ])("requests a sync for linked actions when %s changes", async (_field, updated) => {
    await runUpdate(updated);
    expect(prismaMock.action.findMany).toHaveBeenCalledWith({ where: { communicationId: "comm-1" }, select: { id: true } });
    expect(enqueue).toHaveBeenCalledWith(["act-1", "act-2"]);
  });

  it("does not request a sync when none of those fields changes", async () => {
    await runUpdate({ reporterName: "Outro" });
    expect(prismaMock.action.findMany).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });
});
