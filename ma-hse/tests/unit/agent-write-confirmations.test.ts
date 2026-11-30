import { ActionStatus, CommunicationStatus, RoleCode } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmPendingConfirmation, resetPendingConfirmationStoreForTesting } from "@/lib/agent/confirmations";
import type { AgentToolContext } from "@/lib/agent/permissions";
import { createActionTools } from "@/lib/agent/tools/actions";
import { createCommunicationTools } from "@/lib/agent/tools/communications";

const prismaMock = vi.hoisted(() => ({
  prisma: {
    action: { findFirst: vi.fn(), findMany: vi.fn() },
    communication: { findFirst: vi.fn(), findMany: vi.fn() },
    sEWO: { findFirst: vi.fn() },
    smatAudit: { findFirst: vi.fn() },
    userPlantRole: { findFirst: vi.fn() },
  },
}));
const actionServiceMock = vi.hoisted(() => ({ ActionService: { create: vi.fn(), update: vi.fn(), close: vi.fn() } }));
const communicationServiceMock = vi.hoisted(() => ({ CommunicationService: { create: vi.fn() } }));

vi.mock("@/lib/prisma", () => prismaMock);
vi.mock("@/lib/audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/services/action-service", () => actionServiceMock);
vi.mock("@/lib/services/communication-service", () => communicationServiceMock);

const OWNER = "22222222-2222-4222-8222-222222222222";
const SEWO = "33333333-3333-4333-8333-333333333333";
const ACTION = "11111111-1111-4111-8111-111111111111";

function ctx(overrides: Partial<AgentToolContext> = {}): AgentToolContext {
  return {
    session: {
      user: {
        id: "user-1", name: "User One", email: "user@example.com", image: null, language: "pt", mustChangePassword: false,
        plantRoles: [{ plantId: "plant-1", plantCode: "pl01", role: RoleCode.N3_SAFETY }],
      },
      expires: "2099-01-01T00:00:00.000Z",
    },
    userId: "user-1",
    plantId: "plant-1",
    plantCode: "pl01",
    role: RoleCode.N3_SAFETY,
    ...overrides,
  } as AgentToolContext;
}

function toolByName(name: string, context = ctx()) {
  const found = [...createActionTools(context), ...createCommunicationTools(context)].find((entry) => entry.name === name);
  if (!found) throw new Error(`Tool ${name} not found`);
  return found as unknown as { invoke: (details: unknown, input: string) => Promise<{ ok: boolean; data?: Record<string, unknown> }> };
}

describe("agent writes require confirmation", () => {
  beforeEach(() => {
    resetPendingConfirmationStoreForTesting();
    prismaMock.prisma.sEWO.findFirst.mockResolvedValue({ id: SEWO });
    prismaMock.prisma.userPlantRole.findFirst.mockResolvedValue({ userId: OWNER });
  });
  afterEach(() => {
    vi.clearAllMocks();
    resetPendingConfirmationStoreForTesting();
  });

  it("create_action prepares a confirmation and only creates the action after confirming", async () => {
    actionServiceMock.ActionService.create.mockResolvedValue({
      id: ACTION, title: "Install guard", priority: "HIGH", status: ActionStatus.OPEN, dueDate: null, ownerUserId: OWNER,
      idempotency: { reusedExistingAction: false },
    });
    const context = ctx();

    const prepared = await toolByName("create_action", context).invoke(null, JSON.stringify({
      sourceType: "SEWO", sewoId: SEWO, category: "CORRECTIVE", priority: "HIGH",
      title: "Install guard", description: "Install a fixed guard on the press.", ownerUserId: OWNER,
    }));

    expect(prepared).toMatchObject({ ok: true, data: { requiresConfirmation: true, toolName: "create_action" } });
    expect(actionServiceMock.ActionService.create).not.toHaveBeenCalled();

    await confirmPendingConfirmation({ ctx: context, confirmationId: String(prepared.data?.confirmationId) });

    expect(actionServiceMock.ActionService.create).toHaveBeenCalledWith(expect.objectContaining({
      plantId: "plant-1",
      actorUserId: "user-1",
      payload: expect.objectContaining({ title: "Install guard", sewoId: SEWO }),
    }));
  });

  it("update_action prepares a confirmation for non-priority fields and refuses closed actions", async () => {
    const current = {
      id: ACTION, sequenceNumber: 7, title: "Install guard", description: "Install a fixed guard on the press.",
      ownerUserId: OWNER, priority: "HIGH", category: "CORRECTIVE", level: null,
      dueDate: new Date("2026-12-20T00:00:00.000Z"), status: ActionStatus.OPEN,
    };
    prismaMock.prisma.action.findFirst.mockResolvedValue(current);

    const prepared = await toolByName("update_action").invoke(null, JSON.stringify({ actionId: ACTION, title: "Install a fixed guard" }));
    expect(prepared).toMatchObject({ ok: true, data: { requiresConfirmation: true, toolName: "update_action" } });
    expect(actionServiceMock.ActionService.update).not.toHaveBeenCalled();

    prismaMock.prisma.action.findFirst.mockResolvedValue({ ...current, status: ActionStatus.CLOSED });
    const closed = await toolByName("update_action").invoke(null, JSON.stringify({ actionId: ACTION, title: "Install a fixed guard" }));
    expect(closed).toMatchObject({ ok: false });
  });

  it("create_communication prepares a confirmation instead of writing", async () => {
    const prepared = await toolByName("create_communication").invoke(null, JSON.stringify({
      type: "UNSAFE_CONDITION",
      eventDatetime: "2026-11-20T10:00:00.000Z",
      reporterName: "User One",
      description: "Oil spill near the press line.",
      unsafeConditionType: "SPILL",
    }));

    expect(prepared).toMatchObject({ ok: true, data: { requiresConfirmation: true, toolName: "create_communication" } });
    expect(communicationServiceMock.CommunicationService.create).not.toHaveBeenCalled();
    expect(CommunicationStatus).toBeDefined();
  });
});
