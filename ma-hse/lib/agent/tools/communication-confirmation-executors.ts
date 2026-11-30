import { ActionCategory, ActionSourceType } from "@prisma/client";
import type { z } from "zod";
import {
  AGENT_COMMUNICATION_WRITE_ROLES,
  AgentToolUserError,
  type AgentToolContext,
  runAgentTool,
} from "@/lib/agent/permissions";
import { isCommunicationLinkableStatus } from "@/lib/communication-status";
import { ActionService } from "@/lib/services/action-service";
import { CommunicationService } from "@/lib/services/communication-service";
import { initialStatusForCommunicationCreation } from "@/lib/services/workflow";
import { createCommunicationInput } from "@/lib/validation/dtos";

export const createCommunicationConfirmationPayloadInput = createCommunicationInput;
export type CreateCommunicationConfirmationPayload = z.infer<typeof createCommunicationInput>;

export function assertCommunicationCanBeCreated(ctx: AgentToolContext, payload: CreateCommunicationConfirmationPayload) {
  const initialStatus = initialStatusForCommunicationCreation(ctx.role);
  if (payload.quickAction && !isCommunicationLinkableStatus(initialStatus)) {
    throw new AgentToolUserError("This communication must be validated before actions can be linked.");
  }
}

export async function executeCreateCommunicationConfirmation(ctx: AgentToolContext, payload: CreateCommunicationConfirmationPayload) {
  return runAgentTool({
    ctx,
    toolName: "create_communication_confirmed",
    toolInput: { type: payload.type, descriptionLength: payload.description.length },
    allowedRoles: AGENT_COMMUNICATION_WRITE_ROLES,
    run: async () => {
      assertCommunicationCanBeCreated(ctx, payload);
      const communication = await CommunicationService.create({
        plantId: ctx.plantId,
        payload,
        reporterUserId: ctx.userId,
        actorRole: ctx.role,
      });

      if (payload.quickAction) {
        await ActionService.create({
          plantId: ctx.plantId,
          actorUserId: ctx.userId,
          payload: {
            sourceType: ActionSourceType.COMMUNICATION,
            communicationId: communication.id,
            category: ActionCategory.CORRECTIVE,
            priority: payload.quickAction.priority,
            title: payload.quickAction.title,
            description: payload.quickAction.description,
            ownerUserId: payload.quickAction.ownerUserId,
            dueDate: payload.quickAction.dueDate,
          },
        });
      }

      return {
        id: communication.id,
        code: communication.codigoCompleto ?? communication.codigoAbreviado,
        type: communication.type,
        status: communication.status,
        eventDatetime: communication.eventDatetime,
        reporterName: communication.reporterName,
        description: communication.description,
      };
    },
  });
}
