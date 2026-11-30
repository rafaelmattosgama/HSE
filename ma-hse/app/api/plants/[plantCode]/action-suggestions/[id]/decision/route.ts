import { fail, ok } from "@/lib/api";
import { ACTION_SUGGESTION_ROLES } from "@/lib/action-suggestion-access";
import { parseBody } from "@/lib/http";
import { logger } from "@/lib/logger";
import { findPlantByCode } from "@/lib/plant";
import { requirePlantAccess } from "@/lib/rbac/guards";
import {
  ActionSuggestionError,
  actionSuggestionErrorStatus,
  decideActionSuggestion,
} from "@/lib/services/action-suggestion-service";
import { decideActionSuggestionInput } from "@/lib/validation/dtos";

export async function POST(request: Request, context: { params: Promise<{ plantCode: string; id: string }> }) {
  const { plantCode, id } = await context.params;
  const auth = await requirePlantAccess(plantCode, [...ACTION_SUGGESTION_ROLES]);
  if ("error" in auth) return auth.error;
  const plant = await findPlantByCode(plantCode);
  if (!plant) return fail("NOT_FOUND", "Plant not found", 404);

  const parsed = await parseBody(request, decideActionSuggestionInput);
  if ("error" in parsed) return parsed.error;

  try {
    const result = await decideActionSuggestion({
      plantId: plant.id,
      actorUserId: auth.session.user.id,
      suggestionId: id,
      decision: parsed.data,
    });
    return ok(result);
  } catch (error) {
    if (error instanceof ActionSuggestionError) return fail(error.code, error.message, actionSuggestionErrorStatus(error.code));
    logger.error({ err: error, plantCode, suggestionId: id }, "action_suggestion_decision_failed");
    return fail("ACTION_SUGGESTION_DECISION_FAILED", "Could not save the decision", 500);
  }
}
