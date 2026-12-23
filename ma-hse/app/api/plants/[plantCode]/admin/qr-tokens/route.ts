import { PlantAccessTokenType, Prisma } from "@prisma/client";
import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { env } from "@/lib/env";
import { parseBody } from "@/lib/http";
import { findPlantByCode } from "@/lib/plant";
import { prisma } from "@/lib/prisma";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { PlantQrDemoDisabledError, PlantQrReplacementLockedError, regeneratePlantToken } from "@/lib/auth/plant-token";
import { plantQrPath, QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";
import { getPlantQrState } from "@/lib/services/plant-qr-service";

const qrTokenSchema = z.object({
  type: z.nativeEnum(PlantAccessTokenType),
  regenerate: z.boolean().default(false),
  revoke: z.boolean().default(false),
}).refine((value) => value.regenerate !== value.revoke, {
  message: "Choose exactly one action: regenerate or revoke.",
});

function isMissingDatabaseObjectError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError
    && (error.code === "P2021" || error.code === "P2022");
}

function migrationRequired() {
  return fail("DATABASE_MIGRATION_REQUIRED", "QR token storage is not available.", 503);
}

/** The QR card's summary per type: active or not, creation date, the token once recovered, the replacement switch. */
export async function GET(_request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  try {
    return ok(await getPlantQrState(plant.id));
  } catch (error) {
    if (isMissingDatabaseObjectError(error)) return migrationRequired();
    throw error;
  }
}

export async function POST(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const parsed = await parseBody(request, qrTokenSchema);
  if ("error" in parsed) return parsed.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  if (parsed.data.revoke) {
    try {
      await prisma.plantAccessToken.updateMany({
        where: {
          plantId: plant.id,
          type: parsed.data.type,
          isActive: true,
          revokedAt: null,
        },
        data: {
          isActive: false,
          revokedAt: new Date(),
        },
      });
    } catch (error) {
      if (isMissingDatabaseObjectError(error)) return migrationRequired();
      throw error;
    }

    return ok({ revoked: true, type: parsed.data.type });
  }

  let generated: Awaited<ReturnType<typeof regeneratePlantToken>>;
  try {
    generated = await regeneratePlantToken({
      plantId: plant.id,
      type: parsed.data.type,
      actorUserId: auth.session.user.id,
    });
  } catch (error) {
    if (error instanceof PlantQrReplacementLockedError) {
      return fail("QR_REPLACEMENT_LOCKED", error.message, 403);
    }
    if (error instanceof PlantQrDemoDisabledError) {
      return fail("QR_DEMO_DISABLED", error.message, 403);
    }
    if (isMissingDatabaseObjectError(error)) return migrationRequired();
    throw error;
  }

  const path = plantQrPath(plant.code, parsed.data.type);
  const publicUrl = new URL(path, env.APP_URL);
  publicUrl.searchParams.set("t", generated.token);

  return ok({
    type: parsed.data.type,
    token: generated.token,
    path,
    publicUrl: publicUrl.toString(),
    createdAt: generated.createdAt.toISOString(),
    replaced: generated.replaced,
  });
}
