import { RoleCode } from "@prisma/client";
import { tool } from "@openai/agents";
import { z } from "zod";
import { AgentToolUserError, type AgentToolContext, runAgentTool } from "@/lib/agent/permissions";
import { logger } from "@/lib/logger";
import { findPlantByCode } from "@/lib/plant";
import {
  findSimilarActionKnowledge,
  loadAppliedMeasures,
  searchActionKnowledgeText,
  type AppliedMeasureFilters,
} from "@/lib/services/action-knowledge-retrieval";
import { isStandalonePersonName, sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";

const APPLIED_MEASURE_ROLES = [RoleCode.N0_ADMIN, RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY] as const;
const DISCLAIMER = "These are measures already applied in the group (closed or ongoing actions), not investigations: they have no confirmed root causes.";

const appliedMeasuresInput = z.object({
  query: z.string().trim().min(2).max(240),
  plantCode: z.string().trim().min(1).max(40).optional(),
  origin: z.enum(["COMMUNICATION", "SMAT", "MANUAL"]).optional(),
  status: z.enum(["ONGOING", "CLOSED"]).optional(),
  limit: z.number().int().min(1).max(10).optional(),
});

function canOpenPlant(ctx: AgentToolContext, plantCode: string) {
  if (ctx.role === RoleCode.N0_ADMIN || ctx.role === RoleCode.N1_CORPORATE) return true;
  return ctx.session.user.plantRoles.some((entry) => entry.plantCode === plantCode);
}

export function createAppliedMeasureTools(ctx: AgentToolContext) {
  return [
    tool({
      name: "find_applied_measures",
      description: "Find measures already applied anywhere in the group (ongoing or closed actions from safety communications, SMAT audits and manual actions) that are similar to a problem. These are not investigations and have no confirmed root causes; always include the source plant and status.",
      parameters: appliedMeasuresInput,
      execute: async (input) => runAgentTool({
        ctx,
        toolName: "find_applied_measures",
        toolInput: { queryLength: input.query.length, plantCode: input.plantCode ?? null, origin: input.origin ?? null, status: input.status ?? null, limit: input.limit ?? null },
        allowedRoles: APPLIED_MEASURE_ROLES,
        run: async () => {
          if (isStandalonePersonName(input.query)) {
            return { results: [], semanticUnavailable: false, notice: "Search by a standalone personal name was skipped for privacy. Describe the problem instead.", disclaimer: DISCLAIMER };
          }
          const filters: AppliedMeasureFilters = { sourceType: input.origin, status: input.status };
          if (input.plantCode) {
            const plant = await findPlantByCode(input.plantCode);
            if (!plant) throw new AgentToolUserError("Unknown plant code.");
            filters.plantId = plant.id;
          }
          const limit = input.limit ?? 5;
          const query = sanitizeIncidentKnowledgeEmbeddingText(input.query)?.trim() ?? "";
          if (!query) {
            return { results: [], semanticUnavailable: false, notice: "No privacy-filtered search text was available. Add a description of the problem.", disclaimer: DISCLAIMER };
          }
          let semanticUnavailable = false;
          let actionIds: string[] = [];
          try {
            actionIds = (await findSimilarActionKnowledge({ text: query, filters, limit })).map((hit) => hit.actionId);
          } catch (error) {
            // Never log the query text: only the error.
            logger.warn({ err: error }, "agent_applied_measures_semantic_search_failed");
            semanticUnavailable = true;
            actionIds = await searchActionKnowledgeText({ query, filters, limit });
          }
          const measures = await loadAppliedMeasures(actionIds);
          return {
            results: measures.map((measure) => ({
              measure: measure.measureText,
              closure: measure.closureText,
              origin: measure.originLabel,
              context: measure.contextText,
              area: measure.areaName,
              workstation: measure.workstationName,
              plantCode: measure.plantCode,
              plantName: measure.plantName,
              status: measure.status,
              actionCode: measure.actionCode,
              createdAt: measure.actionCreatedAt.toISOString().slice(0, 10),
              closedAt: measure.actionClosedAt?.toISOString().slice(0, 10) ?? null,
              actionUrl: canOpenPlant(ctx, measure.plantCode) ? `/app/${measure.plantCode}/actions/${measure.actionId}` : null,
            })),
            semanticUnavailable,
            notice: null,
            disclaimer: DISCLAIMER,
          };
        },
      }),
    }),
  ];
}
