import {
  ActionPriority,
  CommunicationImprovementSubtype,
  CommunicationStatus,
  CommunicationType,
} from "@prisma/client";
import { tool } from "@openai/agents";
import { z } from "zod";
import { createPendingConfirmation } from "@/lib/agent/confirmations";
import { formatInternalAgentCopy, getInternalAgentCopy } from "@/lib/agent/i18n";
import {
  canManageCommunicationClassification,
  shouldDeferPublicReportNearMissType,
  shouldDeferPublicReportProfessionalRisk,
  shouldDeferPublicReportUnsafeActType,
  shouldDeferPublicReportUnsafeConditionType,
} from "@/lib/communication-classification";
import { prisma } from "@/lib/prisma";
import {
  AGENT_COMMUNICATION_READ_ROLES,
  AGENT_COMMUNICATION_WRITE_ROLES,
  type AgentToolContext,
  runAgentTool,
} from "@/lib/agent/permissions";
import {
  assertCommunicationCanBeCreated,
  executeCreateCommunicationConfirmation,
} from "@/lib/agent/tools/communication-confirmation-executors";
import { createCommunicationInput } from "@/lib/validation/dtos";

const listCommunicationsInput = z.object({
  status: z.nativeEnum(CommunicationStatus).optional(),
  type: z.nativeEnum(CommunicationType).optional(),
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
  search: z.string().trim().min(1).max(100).optional(),
  areaName: z.string().trim().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(100).default(25),
});

const uuidSchema = { type: "string", format: "uuid" } as const;
const nullableUuidSchema = { anyOf: [uuidSchema, { type: "null" }] } as const;
const recordLevelSchema = { anyOf: [{ type: "string", enum: ["N1", "N2", "N3", "N4"] }, { type: "null" }] } as const;

const createCommunicationToolInput = {
  type: "object",
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: Object.values(CommunicationType) },
    level: recordLevelSchema,
    eventDatetime: { type: "string" },
    reporterName: { type: "string", minLength: 2 },
    reporterEmployeeNo: { type: "string" },
    targetText: { type: "string" },
    targetEmployeeNo: { type: "string" },
    targetEmployeeId: nullableUuidSchema,
    involvedEmployeeIds: { type: "array", items: uuidSchema },
    shiftId: nullableUuidSchema,
    areaId: nullableUuidSchema,
    lineId: nullableUuidSchema,
    workstationId: nullableUuidSchema,
    equipmentId: nullableUuidSchema,
    riskThemeId: uuidSchema,
    unsafeActTypeId: nullableUuidSchema,
    unsafeConditionTypeId: nullableUuidSchema,
    nearMissTypeId: nullableUuidSchema,
    improvementSubtype: { anyOf: [{ type: "string", enum: Object.values(CommunicationImprovementSubtype) }, { type: "null" }] },
    description: { type: "string", minLength: 5 },
    suggestedAction: { type: "string" },
    severityPotential: { type: "string", enum: ["LOW", "MED", "HIGH"] },
    bodyPartId: nullableUuidSchema,
    injuryTypeId: nullableUuidSchema,
    isFatal: { type: "boolean" },
    initialLostDays: { type: "integer", minimum: 0 },
    hasLeave: { type: "boolean" },
    returnDate: { type: "string" },
    attachments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          fileKey: { type: "string", minLength: 3 },
          fileName: { type: "string", minLength: 1 },
          originalName: { type: "string", minLength: 1 },
          contentType: { type: "string", minLength: 3 },
          size: { type: "integer", minimum: 0 },
        },
        required: ["fileKey", "fileName", "contentType"],
      },
    },
    quickAction: {
      type: "object",
      additionalProperties: false,
      properties: {
        title: { type: "string", minLength: 3 },
        description: { type: "string", minLength: 5 },
        ownerUserId: uuidSchema,
        level: recordLevelSchema,
        priority: { type: "string", enum: Object.values(ActionPriority) },
        dueDate: { type: "string" },
      },
      required: ["title", "description", "ownerUserId", "priority"],
    },
  },
  required: ["type", "eventDatetime", "reporterName", "description"],
} as const;

export function createCommunicationTools(ctx: AgentToolContext) {
  return [
    tool({
      name: "list_communications",
      description: "List safety communications for the authenticated user's current plant. Supports status, type, event date range, reporter/worker/description text search, and department or area name filters. Each result includes a URL for opening the record.",
      parameters: listCommunicationsInput,
      execute: async (input) =>
        runAgentTool({
          ctx,
          toolName: "list_communications",
          toolInput: input,
          allowedRoles: AGENT_COMMUNICATION_READ_ROLES,
          run: async () => {
            const defaultStatuses = [
              CommunicationStatus.SUBMITTED,
              CommunicationStatus.PENDING_VALIDATION,
              CommunicationStatus.VALID_OPEN,
              CommunicationStatus.ONGOING,
              CommunicationStatus.CLOSED,
            ];
            const rows = await prisma.communication.findMany({
              where: {
                plantId: ctx.plantId,
                status: input.status ? input.status : { in: defaultStatuses },
                ...(input.type ? { type: input.type } : {}),
                ...(input.dateFrom || input.dateTo
                  ? { eventDatetime: { ...(input.dateFrom ? { gte: new Date(input.dateFrom) } : {}), ...(input.dateTo ? { lte: new Date(input.dateTo) } : {}) } }
                  : {}),
                ...(input.areaName || input.search
                  ? {
                      AND: [
                        ...(input.areaName
                          ? [{
                              OR: [
                                { area: { name: { contains: input.areaName, mode: "insensitive" as const } } },
                                { targetEmployee: { dept: { contains: input.areaName, mode: "insensitive" as const } } },
                                { involvedEmployees: { some: { employee: { dept: { contains: input.areaName, mode: "insensitive" as const } } } } },
                              ],
                            }]
                          : []),
                        ...(input.search
                          ? [{
                              OR: [
                                { codigoCompleto: { contains: input.search, mode: "insensitive" as const } },
                                { codigoAbreviado: { contains: input.search, mode: "insensitive" as const } },
                                { reporterName: { contains: input.search, mode: "insensitive" as const } },
                                { reporterEmployeeNo: { contains: input.search, mode: "insensitive" as const } },
                                { targetText: { contains: input.search, mode: "insensitive" as const } },
                                { targetEmployeeNo: { contains: input.search, mode: "insensitive" as const } },
                                { targetEmployee: { name: { contains: input.search, mode: "insensitive" as const } } },
                                { targetEmployee: { employeeNo: { contains: input.search, mode: "insensitive" as const } } },
                                { involvedEmployees: { some: { employee: { name: { contains: input.search, mode: "insensitive" as const } } } } },
                                { involvedEmployees: { some: { employee: { employeeNo: { contains: input.search, mode: "insensitive" as const } } } } },
                                { description: { contains: input.search, mode: "insensitive" as const } },
                              ],
                            }]
                          : []),
                      ],
                    }
                  : {}),
              },
              include: {
                riskTheme: true,
                unsafeConditionType: true,
                nearMissType: true,
                actions: {
                  select: {
                    id: true,
                    title: true,
                    status: true,
                    dueDate: true,
                  },
                },
                reporterUser: {
                  select: {
                    id: true,
                    name: true,
                  },
                },
              },
              orderBy: { eventDatetime: "desc" },
              take: input.limit,
            });

            const canClassify = canManageCommunicationClassification(ctx.role);
            return rows.map((row) => ({
              id: row.id,
              code: row.codigoCompleto ?? row.codigoAbreviado,
              url: `/app/${encodeURIComponent(ctx.plantCode)}/communications/${encodeURIComponent(row.id)}`,
              type: row.type,
              level: row.level,
              status: row.status,
              eventDatetime: row.eventDatetime,
              reporterName: row.reporterName,
              targetText: row.targetText,
              description: row.description,
              suggestedAction: row.suggestedAction,
              riskTheme: canClassify || !shouldDeferPublicReportProfessionalRisk(row.type) ? row.riskTheme : null,
              unsafeActTypeId: canClassify || !shouldDeferPublicReportUnsafeActType(row.type) ? row.unsafeActTypeId : null,
              unsafeConditionType:
                canClassify || !shouldDeferPublicReportUnsafeConditionType(row.type) ? row.unsafeConditionType : null,
              nearMissType: canClassify || !shouldDeferPublicReportNearMissType(row.type) ? row.nearMissType : null,
              actions: row.actions,
            }));
          },
        }),
    }),
    tool({
      name: "create_communication",
      description: "Prepare the creation of a safety communication in the authenticated user's current plant. Always creates a pending confirmation; nothing is saved until the user confirms.",
      parameters: createCommunicationToolInput as never,
      strict: false,
      execute: async (input) =>
        runAgentTool({
          ctx,
          toolName: "create_communication",
          toolInput: input,
          allowedRoles: AGENT_COMMUNICATION_WRITE_ROLES,
          run: async () => {
            const payload = createCommunicationInput.parse(input);
            assertCommunicationCanBeCreated(ctx, payload);
            const confirmation = await createPendingConfirmation({
              ctx,
              toolName: "create_communication",
              payload,
              allowedRoles: AGENT_COMMUNICATION_WRITE_ROLES,
              summary: formatInternalAgentCopy(getInternalAgentCopy(ctx.session.user.language).createCommunicationSummary, {
                type: payload.type,
                description: payload.description.slice(0, 160),
              }),
              execute: executeCreateCommunicationConfirmation,
            });
            return { requiresConfirmation: true, ...confirmation };
          },
        }),
    }),
  ];
}
