import { PlantAccessTokenType } from "@prisma/client";
import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { parseBody } from "@/lib/http";
import { findPlantByCode } from "@/lib/plant";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { verifyPlantToken } from "@/lib/auth/plant-token";
import { QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";

// The token travels in the body (never the URL) so it does not end up in access logs.
const qrTokenStatusSchema = z.object({
  type: z.nativeEnum(PlantAccessTokenType),
  token: z.string().min(1).max(256),
});

/**
 * Receives a QR copy that an older version left in the admin's browser: says whether it still works and,
 * when it does, keeps it on the server so every admin of the plant sees the QR.
 */
export async function POST(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const parsed = await parseBody(request, qrTokenStatusSchema);
  if ("error" in parsed) return parsed.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  const tokenRecord = await verifyPlantToken({
    plantId: plant.id,
    type: parsed.data.type,
    token: parsed.data.token,
    rememberValue: true,
  });

  return ok({ active: Boolean(tokenRecord) });
}
