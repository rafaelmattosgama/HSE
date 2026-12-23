import { PlantAccessTokenType } from "@prisma/client";
import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { parseBody } from "@/lib/http";
import { findPlantByCode } from "@/lib/plant";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";
import { setPlantQrReplacement } from "@/lib/services/plant-qr-service";

const replacementSchema = z.object({
  type: z.nativeEnum(PlantAccessTokenType),
  enabled: z.boolean(),
});

/** Turns "Allow replacing the QR" on or off for one plant and one QR type. */
export async function PUT(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const parsed = await parseBody(request, replacementSchema);
  if ("error" in parsed) return parsed.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  return ok(await setPlantQrReplacement({
    plantId: plant.id,
    type: parsed.data.type,
    enabled: parsed.data.enabled,
    actorUserId: auth.session.user.id,
  }));
}
