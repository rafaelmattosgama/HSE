import { ActionSuggestionTrigger } from "@prisma/client";
import { tool } from "@openai/agents";
import { z } from "zod";
import { ACTION_SUGGESTION_ROLES } from "@/lib/action-suggestion-access";
import { AgentToolUserError, type AgentToolContext, runAgentTool } from "@/lib/agent/permissions";
import { LINKABLE_COMMUNICATION_STATUSES } from "@/lib/communication-status";
import { prisma } from "@/lib/prisma";
import { ActionSuggestionError, generateActionSuggestions, type SuggestionTarget } from "@/lib/services/action-suggestion-service";

const proposeInput = z.object({
  sewoId: z.string().trim().min(1).max(80).optional(),
  communicationId: z.string().trim().min(1).max(80).optional(),
}).strict().refine((value) => Boolean(value.sewoId) !== Boolean(value.communicationId), {
  message: "Indicate exactly one S-EWO or communication",
});

async function resolveTarget(ctx: AgentToolContext, input: z.infer<typeof proposeInput>): Promise<{ target: SuggestionTarget; pageUrl: string }> {
  if (input.sewoId) {
    const sewo = await prisma.sEWO.findFirst({
      where: { plantId: ctx.plantId, deletedAt: null, OR: [{ id: input.sewoId }, { codigoSewo: input.sewoId }] },
      select: { id: true },
    });
    if (!sewo) throw new AgentToolUserError("No S-EWO matched that reference in this plant.");
    return { target: { sewoId: sewo.id }, pageUrl: `/app/${ctx.plantCode}/sewo?sewoId=${sewo.id}` };
  }
  const communication = await prisma.communication.findFirst({
    where: {
      plantId: ctx.plantId,
      status: { in: [...LINKABLE_COMMUNICATION_STATUSES] },
      OR: [{ id: input.communicationId }, { codigoCompleto: input.communicationId }, { codigoAbreviado: input.communicationId }],
    },
    select: { id: true },
  });
  if (!communication) throw new AgentToolUserError("No validated communication matched that reference in this plant.");
  return { target: { communicationId: communication.id }, pageUrl: `/app/${ctx.plantCode}/communications/${communication.id}` };
}

export function createActionSuggestionTools(ctx: AgentToolContext) {
  return [
    tool({
      name: "propose_actions",
      description:
        "Propose corrective or preventive measures for one S-EWO or validated communication of the current plant, based on measures taken in similar cases across all plants. Proposals are saved as pending suggestions that a person must accept on the record page; this tool never creates actions.",
      parameters: proposeInput,
      execute: async (input) =>
        runAgentTool({
          ctx,
          toolName: "propose_actions",
          toolInput: input,
          allowedRoles: ACTION_SUGGESTION_ROLES,
          run: async () => {
            const { target, pageUrl } = await resolveTarget(ctx, input);
            try {
              const result = await generateActionSuggestions({
                plantId: ctx.plantId,
                actorUserId: ctx.userId,
                locale: ctx.session.user.language ?? "en",
                target,
                trigger: ActionSuggestionTrigger.AGENT,
              });
              return {
                notice: result.notice,
                pageUrl,
                suggestions: result.suggestions
                  .filter((suggestion) => suggestion.status === "PENDING")
                  .map((suggestion) => ({
                    title: suggestion.title,
                    description: suggestion.description,
                    category: suggestion.category,
                    rationale: suggestion.rationale,
                    sources: suggestion.sources.map((source) => ({
                      code: source.sourceCode,
                      plant: source.sourcePlantName || null,
                      measure: source.measureText,
                      sameCause: source.matchedCause,
                      appliedStatus: source.appliedStatus ?? null,
                    })),
                  })),
              };
            } catch (error) {
              if (error instanceof ActionSuggestionError) throw new AgentToolUserError(error.message);
              throw error;
            }
          },
        }),
    }),
  ];
}
