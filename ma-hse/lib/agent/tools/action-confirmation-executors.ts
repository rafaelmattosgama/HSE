import { ActionPriority, ActionStatus } from "@prisma/client";
import { LINKABLE_COMMUNICATION_STATUSES } from "@/lib/communication-status";
import { ActionService } from "@/lib/services/action-service";
import { prisma } from "@/lib/prisma";
import { canCloseAction } from "@/lib/rbac/action-close";
import {
  AGENT_ACTION_ROLES,
  AGENT_CLOSE_ACTION_ROLES,
  AGENT_CONTROLLED_OPERATION_ROLES,
  AgentToolUserError,
  type AgentToolContext,
  runAgentTool,
} from "@/lib/agent/permissions";
import { closeActionInput, createActionInput, updateActionInput } from "@/lib/validation/dtos";
import { z } from "zod";

export async function assertCreateActionReferences(ctx: AgentToolContext, payload: z.infer<typeof createActionInput>) {
  if (payload.sourceType === "COMMUNICATION" && payload.communicationId) {
    const communication = await prisma.communication.findFirst({
      where: { id: payload.communicationId, plantId: ctx.plantId, status: { in: [...LINKABLE_COMMUNICATION_STATUSES] } },
      select: { id: true },
    });
    if (!communication) throw new AgentToolUserError("Select a validated communication for this plant.");
  }

  if (payload.sourceType === "SEWO" && payload.sewoId) {
    const sewo = await prisma.sEWO.findFirst({
      where: { id: payload.sewoId, plantId: ctx.plantId, deletedAt: null },
      select: { id: true },
    });
    if (!sewo) throw new AgentToolUserError("Select an existing S-EWO record for this plant.");
  }

  if (payload.sourceType === "SMAT" && payload.smatAuditId) {
    const smat = await prisma.smatAudit.findFirst({
      where: { id: payload.smatAuditId, plantId: ctx.plantId },
      select: { id: true },
    });
    if (!smat) throw new AgentToolUserError("Select an existing SMAT record for this plant.");
  }

  const owner = await prisma.userPlantRole.findFirst({
    where: { plantId: ctx.plantId, userId: payload.ownerUserId, user: { isActive: true } },
    select: { userId: true },
  });
  if (!owner) throw new AgentToolUserError("Select an active action owner for this plant.");
}

export const closeActionConfirmationPayloadInput = closeActionInput.extend({
  actionId: z.string().min(1),
});

export type CloseActionConfirmationPayload = z.infer<typeof closeActionConfirmationPayloadInput>;

export const updateActionPriorityConfirmationPayloadInput = z.object({
  actionId: z.string().min(1),
  priority: z.nativeEnum(ActionPriority),
});

export type UpdateActionPriorityConfirmationPayload = z.infer<typeof updateActionPriorityConfirmationPayloadInput>;

export async function executeCloseActionConfirmation(ctx: AgentToolContext, payload: CloseActionConfirmationPayload) {
  return runAgentTool({
    ctx,
    toolName: "close_action_confirmed",
    toolInput: payload,
    allowedRoles: AGENT_CLOSE_ACTION_ROLES,
    run: async () => {
      const currentAction = await prisma.action.findFirst({
        where: { id: payload.actionId, plantId: ctx.plantId },
        select: { id: true, ownerUserId: true },
      });
      if (!currentAction) throw new AgentToolUserError("Action not found for this plant.");
      if (!canCloseAction({ actorRole: ctx.role, actorUserId: ctx.userId, ownerUserId: currentAction.ownerUserId })) {
        throw new AgentToolUserError("You can only close actions assigned to you.");
      }

      const updated = await ActionService.close({
        actionId: payload.actionId,
        actorUserId: ctx.userId,
        payload: {
          closureComment: payload.closureComment,
          closedAt: payload.closedAt,
          evidence: payload.evidence,
        },
      });

      return {
        id: updated.id,
        title: updated.title,
        status: updated.status,
        closedAt: updated.closedAt,
      };
    },
  });
}

export async function executeUpdateActionPriorityConfirmation(
  ctx: AgentToolContext,
  payload: UpdateActionPriorityConfirmationPayload,
) {
  return runAgentTool({
    ctx,
    toolName: "update_action_priority_confirmed",
    toolInput: payload,
    allowedRoles: AGENT_CONTROLLED_OPERATION_ROLES,
    run: async () => {
      const currentAction = await prisma.action.findFirst({
        where: { id: payload.actionId, plantId: ctx.plantId },
        select: {
          id: true,
          sequenceNumber: true,
          title: true,
          description: true,
          ownerUserId: true,
          category: true,
          level: true,
          dueDate: true,
          status: true,
        },
      });
      if (!currentAction) throw new AgentToolUserError("Action not found for this plant.");

      const updatePayload = updateActionInput.parse({
        title: currentAction.title,
        description: currentAction.description,
        ownerUserId: currentAction.ownerUserId,
        priority: payload.priority,
        category: currentAction.category,
        level: currentAction.level,
        dueDate: currentAction.dueDate,
      });
      const updated = await ActionService.update({
        actionId: currentAction.id,
        actorUserId: ctx.userId,
        payload: updatePayload,
      });

      return {
        id: updated.id,
        sequenceNumber: updated.sequenceNumber,
        title: updated.title,
        priority: updated.priority,
        status: updated.status,
      };
    },
  });
}

export const createActionConfirmationPayloadInput = createActionInput;
export type CreateActionConfirmationPayload = z.infer<typeof createActionInput>;

export async function executeCreateActionConfirmation(ctx: AgentToolContext, payload: CreateActionConfirmationPayload) {
  return runAgentTool({
    ctx,
    toolName: "create_action_confirmed",
    toolInput: payload,
    allowedRoles: AGENT_ACTION_ROLES,
    run: async () => {
      // Re-validate: the referenced records may have changed since the confirmation was prepared.
      await assertCreateActionReferences(ctx, payload);
      const action = await ActionService.create({ plantId: ctx.plantId, actorUserId: ctx.userId, payload });
      return {
        id: action.id,
        reusedExistingAction: action.idempotency.reusedExistingAction,
        title: action.title,
        priority: action.priority,
        status: action.status,
        dueDate: action.dueDate,
        ownerUserId: action.ownerUserId,
      };
    },
  });
}

export const updateActionFieldsConfirmationPayloadInput = z.object({
  actionId: z.string().min(1),
  payload: updateActionInput,
});
export type UpdateActionFieldsConfirmationPayload = z.infer<typeof updateActionFieldsConfirmationPayloadInput>;

export async function executeUpdateActionFieldsConfirmation(ctx: AgentToolContext, input: UpdateActionFieldsConfirmationPayload) {
  return runAgentTool({
    ctx,
    toolName: "update_action_confirmed",
    toolInput: input,
    allowedRoles: AGENT_CONTROLLED_OPERATION_ROLES,
    run: async () => {
      const current = await prisma.action.findFirst({
        where: { id: input.actionId, plantId: ctx.plantId },
        select: { id: true, status: true },
      });
      if (!current) throw new AgentToolUserError("Action not found for this plant.");
      if (current.status === ActionStatus.CLOSED) throw new AgentToolUserError("Action is already closed.");
      const owner = await prisma.userPlantRole.findFirst({
        where: { plantId: ctx.plantId, userId: input.payload.ownerUserId, user: { isActive: true } },
        select: { userId: true },
      });
      if (!owner) throw new AgentToolUserError("Select an active action owner for this plant.");

      const updated = await ActionService.update({ actionId: current.id, actorUserId: ctx.userId, payload: input.payload });
      return {
        id: updated.id,
        sequenceNumber: updated.sequenceNumber,
        title: updated.title,
        description: updated.description,
        ownerUserId: updated.ownerUserId,
        priority: updated.priority,
        category: updated.category,
        level: updated.level,
        status: updated.status,
        dueDate: updated.dueDate,
      };
    },
  });
}
