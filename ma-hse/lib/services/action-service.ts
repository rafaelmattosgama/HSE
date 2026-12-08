import { ActionPriority, ActionSourceType, ActionStatus, ActionUpdateKind, Prisma, SEWOStatus } from "@prisma/client";
import { addDays } from "date-fns";
import { buildDiff, writeAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { ActionAlertService } from "@/lib/services/action-alert-service";
import { enqueueActionKnowledgeSync } from "@/lib/services/action-knowledge-queue";
import { isCommunicationLinkableStatus } from "@/lib/communication-status";
import { CommunicationService } from "@/lib/services/communication-service";
import { getSlaConfig } from "@/lib/services/parameter-service";
import { SewaService } from "@/lib/services/sewo-service";
import type { BulkCloseActionInput, CloseActionInput, CreateActionFollowUpInput, CreateActionInput, ReopenActionInput, UpdateActionInput } from "@/lib/validation/dtos";

function calculateDueDate(priority: ActionPriority, slaDays: Record<ActionPriority, number>, inputDueDate?: Date) {
  if (inputDueDate) {
    return inputDueDate;
  }

  return addDays(new Date(), slaDays[priority]);
}

const OPEN_LINKED_ACTION_STATUSES = [ActionStatus.OPEN, ActionStatus.ONGOING] as const;
const PENDING_COMMUNICATION_LINK_MESSAGE = "This communication must be validated before actions or S-EWO can be linked.";

export class ActionValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "ActionValidationError";
  }
}

async function lockCommunicationActionCreation(tx: Prisma.TransactionClient, communicationId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`action:communication:${communicationId}`}))`;
}

export const ActionService = {
  async syncParentStatuses(input: {
    actionId?: string | null;
    communicationId?: string | null;
    sewoId?: string | null;
  }) {
    if (input.communicationId) {
      await CommunicationService.syncStatusWithActions(input.communicationId);
    }

    const sewoIds = new Set<string>();
    if (input.sewoId) {
      sewoIds.add(input.sewoId);
    }

    if (input.actionId) {
      const links = await prisma.sEWOActionLink.findMany({
        where: { actionId: input.actionId },
        select: { sewoId: true },
      });

      links.forEach((entry) => sewoIds.add(entry.sewoId));
    }

    for (const sewoId of sewoIds) {
      await SewaService.syncStatusWithActions(sewoId);
    }
  },

  async notifyAssignees(actionId: string) {
    try {
      await ActionAlertService.sendNewActionAlerts(actionId);
    } catch (error) {
      logger.error(
        {
          error,
          actionId,
        },
        "failed_to_notify_action_assignees",
      );
    }
  },

  async reopenSewoStatusForNewAction(sewoId: string) {
    const sewo = await prisma.sEWO.findUniqueOrThrow({ where: { id: sewoId } });
    if (sewo.deletedAt || sewo.status === SEWOStatus.IN_APPROVAL || sewo.status === SEWOStatus.REJECTED) {
      return;
    }

    const reopenedStatus =
      sewo.approvedAt || sewo.approvedByUserId || sewo.status === SEWOStatus.APPROVED
        ? SEWOStatus.APPROVED
        : SEWOStatus.DRAFT;

    if (sewo.status !== reopenedStatus) {
      await prisma.sEWO.update({
        where: { id: sewoId },
        data: { status: reopenedStatus },
      });
    }
  },

  async create(input: {
    plantId: string;
    actorUserId: string;
    payload: CreateActionInput;
  }) {
    if (input.payload.sourceType === ActionSourceType.COMMUNICATION && input.payload.communicationId) {
      const communication = await prisma.communication.findFirst({
        where: {
          id: input.payload.communicationId,
          plantId: input.plantId,
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (!communication || !isCommunicationLinkableStatus(communication.status)) {
        throw new ActionValidationError("INVALID_COMMUNICATION", PENDING_COMMUNICATION_LINK_MESSAGE);
      }
    }

    if (input.payload.sourceType === ActionSourceType.SEWO && input.payload.sewoId) {
      const sewo = await prisma.sEWO.findFirst({
        where: {
          id: input.payload.sewoId,
          plantId: input.plantId,
          deletedAt: null,
        },
        select: { id: true },
      });

      if (!sewo) {
        throw new ActionValidationError("INVALID_SEWO", "Select an existing S-EWO record for this plant.");
      }
    }

    const sla = await getSlaConfig(input.plantId);
    let reusedExistingAction = false;
    const action = await prisma.$transaction(async (tx) => {
      if (input.payload.sourceType === ActionSourceType.COMMUNICATION && input.payload.communicationId) {
        await lockCommunicationActionCreation(tx, input.payload.communicationId);

        const existingAction = await tx.action.findFirst({
          where: {
            plantId: input.plantId,
            communicationId: input.payload.communicationId,
            status: {
              in: [...OPEN_LINKED_ACTION_STATUSES],
            },
          },
          orderBy: {
            createdAt: "asc",
          },
          include: {
            coOwners: true,
          },
        });

        if (existingAction) {
          reusedExistingAction = true;
          return existingAction;
        }
      }

      const latest = await tx.action.findFirst({
        where: {
          plantId: input.plantId,
          sequenceNumber: {
            not: null,
          },
        },
        orderBy: {
          sequenceNumber: "desc",
        },
        select: {
          sequenceNumber: true,
        },
      });

      const createdAction = await tx.action.create({
        data: {
          plantId: input.plantId,
          sequenceNumber: (latest?.sequenceNumber ?? 0) + 1,
          sourceType: input.payload.sourceType as ActionSourceType,
          manualOrigin: input.payload.sourceType === ActionSourceType.MANUAL ? input.payload.manualOrigin : null,
          level: input.payload.level ?? null,
          communicationId: input.payload.sourceType === ActionSourceType.COMMUNICATION ? input.payload.communicationId : null,
          sewoId: input.payload.sourceType === ActionSourceType.SEWO ? input.payload.sewoId : null,
          category: input.payload.category,
          priority: input.payload.priority,
          title: input.payload.title,
          description: input.payload.description,
          ownerUserId: input.payload.ownerUserId,
          dueDate: calculateDueDate(input.payload.priority, sla, input.payload.dueDate),
          coOwners: input.payload.coOwnerIds?.length
            ? {
                createMany: {
                  data: input.payload.coOwnerIds.map((userId) => ({ userId })),
                },
              }
            : undefined,
        },
        include: {
          coOwners: true,
        },
      });

      await tx.actionUpdate.create({
        data: {
          actionId: createdAction.id,
          kind: ActionUpdateKind.CREATED,
          content: "Ação criada",
          statusTo: ActionStatus.OPEN,
          createdById: input.actorUserId,
        },
      });

      if (input.payload.sourceType === ActionSourceType.SMAT && input.payload.smatAuditId) {
        await tx.smatAuditActionLink.create({
          data: {
            smatAuditId: input.payload.smatAuditId,
            actionId: createdAction.id,
          },
        });
      }

      if (
        input.payload.sourceType === ActionSourceType.COMPETENCE
        && input.payload.competenceWorkerId
        && input.payload.competenceTypeId
      ) {
        await tx.competenceActionLink.create({
          data: {
            competenceWorkerId: input.payload.competenceWorkerId,
            competenceTypeId: input.payload.competenceTypeId,
            actionId: createdAction.id,
          },
        });
      }

      if (input.payload.sourceType === ActionSourceType.FIRE_SAFETY_EQUIPMENT && input.payload.fireEquipmentId) {
        await tx.fireEquipmentActionLink.create({
          data: {
            fireEquipmentId: input.payload.fireEquipmentId,
            actionId: createdAction.id,
          },
        });
      }

      return createdAction;
    });

    if (!reusedExistingAction) {
      await writeAuditLog({
        entityType: "Action",
        entityId: action.id,
        action: "CREATE",
        actorUserId: input.actorUserId,
        plantId: input.plantId,
        diff: {
          before: null,
          after: action as unknown as Record<string, unknown>,
          fieldsChanged: Object.keys(action),
        },
      });
    }

    if (action.sewoId) {
      await this.reopenSewoStatusForNewAction(action.sewoId);
    }

    await this.syncParentStatuses({
      actionId: action.id,
      communicationId: action.communicationId,
      sewoId: action.sewoId,
    });

    await enqueueActionKnowledgeSync([action.id]);

    if (!reusedExistingAction) {
      void this.notifyAssignees(action.id);
    }

    return {
      ...action,
      idempotency: {
        reusedExistingAction,
      },
    };
  },

  async deleteAction(input: {
    actionId: string;
    actorUserId: string;
  }) {
    const before = await prisma.action.findUniqueOrThrow({
      where: { id: input.actionId },
    });

    await prisma.$transaction(async (tx) => {
      await tx.actionEvidenceAttachment.deleteMany({ where: { actionId: input.actionId } });
      await tx.actionCoOwner.deleteMany({ where: { actionId: input.actionId } });
      await tx.sEWOActionLink.deleteMany({ where: { actionId: input.actionId } });
      await tx.smatAuditActionLink.deleteMany({ where: { actionId: input.actionId } });
      await tx.competenceActionLink.deleteMany({ where: { actionId: input.actionId } });
      await tx.fireEquipmentActionLink.deleteMany({ where: { actionId: input.actionId } });
      await tx.action.delete({ where: { id: input.actionId } });

      await tx.auditLog.create({
        data: {
          entityType: "Action",
          entityId: input.actionId,
          action: "DELETE",
          actorUserId: input.actorUserId,
          plantId: before.plantId,
          diffJson: {
            before,
            after: null,
            fieldsChanged: Object.keys(before),
          } as unknown as Prisma.InputJsonValue,
        },
      });
    });

    await this.syncParentStatuses({
      actionId: input.actionId,
      communicationId: before.communicationId,
      sewoId: before.sewoId,
    });

    return { id: input.actionId };
  },

  async close(input: {
    actionId: string;
    actorUserId: string;
    payload: CloseActionInput;
  }) {
    const before = await prisma.action.findUniqueOrThrow({ where: { id: input.actionId } });
    if (before.status === ActionStatus.CLOSED) {
      throw new ActionValidationError("ACTION_ALREADY_CLOSED", "This action is already closed.");
    }

    const action = await prisma.$transaction(async (tx) => {
      const closedUpdate = await tx.actionUpdate.create({
        data: {
          actionId: input.actionId,
          kind: ActionUpdateKind.CLOSED,
          content: input.payload.closureComment,
          statusFrom: before.status,
          statusTo: ActionStatus.CLOSED,
          createdById: input.actorUserId,
        },
      });
      const updatedAction = await tx.action.update({
        where: { id: input.actionId },
        data: {
          status: ActionStatus.CLOSED,
          closedAt: input.payload.closedAt,
          closedBy: input.actorUserId,
          closureComment: input.payload.closureComment,
          evidenceAttachments: input.payload.evidence.length
            ? {
                createMany: {
                  data: input.payload.evidence.map((entry) => ({
                    ...entry,
                    updateId: closedUpdate.id,
                    uploadedById: input.actorUserId,
                  })),
                },
              }
            : undefined,
        },
        include: { evidenceAttachments: true },
      });
      await writeAuditLog({
        entityType: "Action",
        entityId: input.actionId,
        action: "CLOSE",
        actorUserId: input.actorUserId,
        plantId: updatedAction.plantId,
        diff: buildDiff(before as unknown as Record<string, unknown>, updatedAction as unknown as Record<string, unknown>),
      }, tx);
      return updatedAction;
    });

    await this.syncParentStatuses({
      actionId: action.id,
      communicationId: action.communicationId,
      sewoId: action.sewoId,
    });

    await enqueueActionKnowledgeSync([input.actionId]);

    return action;
  },

  async addFollowUp(input: {
    actionId: string;
    actorUserId: string;
    payload: CreateActionFollowUpInput;
  }) {
    const before = await prisma.action.findUniqueOrThrow({ where: { id: input.actionId } });
    if (before.status === ActionStatus.CLOSED) {
      throw new ActionValidationError("ACTION_ALREADY_CLOSED", "Reopen the action before adding a follow-up.");
    }

    const nextStatus = before.status === ActionStatus.OPEN ? ActionStatus.ONGOING : before.status;
    const kind = before.status === nextStatus ? ActionUpdateKind.COMMENT : ActionUpdateKind.STATUS_CHANGED;
    const result = await prisma.$transaction(async (tx) => {
      const update = await tx.actionUpdate.create({
        data: {
          actionId: input.actionId,
          kind,
          content: input.payload.comment,
          statusFrom: before.status,
          statusTo: nextStatus,
          createdById: input.actorUserId,
        },
      });
      if (input.payload.evidence.length) {
        await tx.actionEvidenceAttachment.createMany({
          data: input.payload.evidence.map((entry) => ({
            ...entry,
            actionId: input.actionId,
            updateId: update.id,
            uploadedById: input.actorUserId,
          })),
        });
      }
      const action = await tx.action.update({
        where: { id: input.actionId },
        data: { status: nextStatus },
      });
      await writeAuditLog({
        entityType: "Action",
        entityId: input.actionId,
        action: kind === ActionUpdateKind.STATUS_CHANGED ? "STARTED_FOLLOW_UP" : "FOLLOW_UP_ADDED",
        actorUserId: input.actorUserId,
        plantId: action.plantId,
        diff: buildDiff(before as unknown as Record<string, unknown>, { status: nextStatus, update } as unknown as Record<string, unknown>),
      }, tx);
      return tx.actionUpdate.findUniqueOrThrow({
        where: { id: update.id },
        include: { createdBy: { select: { id: true, name: true } }, attachments: true },
      });
    });

    await this.syncParentStatuses({ actionId: input.actionId, communicationId: before.communicationId, sewoId: before.sewoId });
    await enqueueActionKnowledgeSync([input.actionId]);

    return result;
  },

  async update(input: {
    actionId: string;
    actorUserId: string;
    payload: UpdateActionInput;
  }) {
    const before = await prisma.action.findUniqueOrThrow({ where: { id: input.actionId } });

    const action = await prisma.action.update({
      where: { id: input.actionId },
      data: {
        title: input.payload.title,
        description: input.payload.description,
        ownerUserId: input.payload.ownerUserId,
        priority: input.payload.priority,
        category: input.payload.category,
        level: input.payload.level ?? null,
        dueDate: input.payload.dueDate ?? before.dueDate,
      },
    });

    await writeAuditLog({
      entityType: "Action",
      entityId: input.actionId,
      action: "UPDATE",
      actorUserId: input.actorUserId,
      plantId: action.plantId,
      diff: buildDiff(before as unknown as Record<string, unknown>, action as unknown as Record<string, unknown>),
    });

    const dueDateChanged = input.payload.dueDate && input.payload.dueDate.getTime() !== before.dueDate.getTime();
    const fieldsChanged = [
      input.payload.title !== before.title,
      input.payload.description !== before.description,
      input.payload.ownerUserId !== before.ownerUserId,
      input.payload.priority !== before.priority,
      input.payload.category !== before.category,
      input.payload.level !== undefined && input.payload.level !== before.level,
      Boolean(dueDateChanged),
    ].some(Boolean);
    if (fieldsChanged) {
      const dateText = (date: Date) => date.toISOString().slice(0, 10);
      await prisma.actionUpdate.create({
        data: {
          actionId: input.actionId,
          kind: ActionUpdateKind.DETAILS_CHANGED,
          content: dueDateChanged
            ? `Detalhes atualizados. Prazo alterado de ${dateText(before.dueDate)} para ${dateText(action.dueDate)}.`
            : "Detalhes da ação atualizados.",
          statusFrom: action.status,
          statusTo: action.status,
          createdById: input.actorUserId,
        },
      });
    }

    await enqueueActionKnowledgeSync([input.actionId]);

    return action;
  },

  async closeMany(input: {
    actorUserId: string;
    payload: BulkCloseActionInput;
  }) {
    const results = [];
    for (const actionId of input.payload.actionIds) {
      results.push(
        await this.close({
          actionId,
          actorUserId: input.actorUserId,
          payload: {
            closureComment: input.payload.closureComment,
            closedAt: input.payload.closedAt,
            evidence: input.payload.evidence,
          },
        }),
      );
    }
    return results;
  },

  async reopen(input: {
    actionId: string;
    actorUserId: string;
    payload: ReopenActionInput;
  }) {
    const before = await prisma.action.findUniqueOrThrow({ where: { id: input.actionId } });

    const action = await prisma.$transaction(async (tx) => {
      const reopened = await tx.action.update({
        where: { id: input.actionId },
        data: {
          status: ActionStatus.OPEN,
          reopenedAt: new Date(),
          reopenedBy: input.actorUserId,
          reopenReason: input.payload.reason,
        },
      });
      await tx.actionUpdate.create({
        data: {
          actionId: input.actionId,
          kind: ActionUpdateKind.REOPENED,
          content: input.payload.reason,
          statusFrom: before.status,
          statusTo: ActionStatus.OPEN,
          createdById: input.actorUserId,
        },
      });
      await writeAuditLog({
        entityType: "Action",
        entityId: input.actionId,
        action: "REOPEN",
        actorUserId: input.actorUserId,
        plantId: reopened.plantId,
        diff: buildDiff(before as unknown as Record<string, unknown>, reopened as unknown as Record<string, unknown>),
      }, tx);
      return reopened;
    });

    await this.syncParentStatuses({
      actionId: action.id,
      communicationId: action.communicationId,
      sewoId: action.sewoId,
    });

    await enqueueActionKnowledgeSync([input.actionId]);

    return action;
  },

  async findOverdueActions() {
    const now = new Date();
    return prisma.action.findMany({
      where: {
        status: {
          in: [ActionStatus.OPEN, ActionStatus.ONGOING],
        },
        dueDate: {
          lt: now,
        },
      },
      include: {
        plant: true,
        ownerUser: true,
        coOwners: {
          include: {
            user: true,
          },
        },
      },
    });
  },

  async sendOverdueNotifications() {
    return ActionAlertService.sendOverdueActionAlerts();
  },

  async sendDueDateNotifications(referenceDate = new Date()) {
    return ActionAlertService.sendThreeDaysBeforeDueDateAlerts({ referenceDate });
  },
};
