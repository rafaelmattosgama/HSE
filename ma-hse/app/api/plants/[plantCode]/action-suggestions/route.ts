import { fail, ok } from "@/lib/api";
import { ACTION_SUGGESTION_ROLES } from "@/lib/action-suggestion-access";
import { parseBody } from "@/lib/http";
import { logger } from "@/lib/logger";
import { findPlantByCode } from "@/lib/plant";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { getServerUiLocale } from "@/lib/server-ui-language";
import {
  ActionSuggestionError,
  actionSuggestionErrorStatus,
  generateActionSuggestions,
  listActionSuggestions,
  type SuggestionTarget,
} from "@/lib/services/action-suggestion-service";
import { actionSuggestionTargetInput } from "@/lib/validation/dtos";

function toTarget(input: { sewoId?: string; communicationId?: string }): SuggestionTarget {
  return input.sewoId ? { sewoId: input.sewoId } : { communicationId: input.communicationId! };
}

export async function GET(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, [...ACTION_SUGGESTION_ROLES]);
  if ("error" in auth) return auth.error;
  const plant = await findPlantByCode(plantCode);
  if (!plant) return fail("NOT_FOUND", "Plant not found", 404);

  const searchParams = new URL(request.url).searchParams;
  const parsed = actionSuggestionTargetInput.safeParse({
    ...(searchParams.get("sewoId") ? { sewoId: searchParams.get("sewoId") } : {}),
    ...(searchParams.get("communicationId") ? { communicationId: searchParams.get("communicationId") } : {}),
  });
  if (!parsed.success) return fail("INVALID_INPUT", "Indicate exactly one S-EWO or communication", 422);

  try {
    return ok(await listActionSuggestions({ plantId: plant.id, target: toTarget(parsed.data) }));
  } catch (error) {
    logger.error({ err: error, plantCode }, "action_suggestions_list_failed");
    return fail("ACTION_SUGGESTIONS_FAILED", "Could not load suggestions", 500);
  }
}

export async function POST(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, [...ACTION_SUGGESTION_ROLES]);
  if ("error" in auth) return auth.error;
  const plant = await findPlantByCode(plantCode);
  if (!plant) return fail("NOT_FOUND", "Plant not found", 404);

  const parsed = await parseBody(request, actionSuggestionTargetInput);
  if ("error" in parsed) return parsed.error;

  try {
    const locale = await getServerUiLocale({ userLanguage: auth.session.user.language, plantLanguage: plant.defaultLanguage });
    const result = await generateActionSuggestions({
      plantId: plant.id,
      actorUserId: auth.session.user.id,
      locale,
      target: toTarget(parsed.data),
    });
    return ok(result);
  } catch (error) {
    if (error instanceof ActionSuggestionError) return fail(error.code, error.message, actionSuggestionErrorStatus(error.code));
    logger.error({ err: error, plantCode }, "action_suggestions_generate_failed");
    return fail("ACTION_SUGGESTIONS_FAILED", "Could not generate suggestions", 500);
  }
}
