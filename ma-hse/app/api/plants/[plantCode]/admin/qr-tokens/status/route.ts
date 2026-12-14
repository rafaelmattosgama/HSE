import { PlantAccessTokenType, RoleCode } from "@prisma/client";
import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { parseBody } from "@/lib/http";
import { findPlantByCode } from "@/lib/plant";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { verifyPlantToken } from "@/lib/auth/plant-token";

// The token travels in the body (never the URL) so it does not end up in access logs.
const qrTokenStatusSchema = z.object({
  type: z.nativeEnum(PlantAccessTokenType),
  token: z.string().min(1).max(256),
});

/** Tells the QR token manager whether the link saved in the browser still works. */
export async function POST(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, [
    RoleCode.N0_ADMIN,
    RoleCode.N1_CORPORATE,
    RoleCode.N2_PLANT_MANAGER,
    RoleCode.N3_SAFETY,
  ]);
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
  });

  return ok({ active: Boolean(tokenRecord) });
}
