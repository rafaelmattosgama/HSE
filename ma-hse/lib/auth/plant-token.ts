import { PlantAccessTokenType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { writeAuditLog } from "@/lib/audit";
import { generateAccessTokenValue, hashAccessToken } from "@/lib/security";
import { sealPlantToken } from "@/lib/plant-token-crypto";
import { readQrReplacement, writeQrReplacement } from "@/lib/services/plant-qr-service";

/** The plant has an active QR of this type and has not turned on "Allow replacing the QR". */
export class PlantQrReplacementLockedError extends Error {
  constructor() {
    super("This plant's QR is protected. Turn on \"Allow replacing the QR\" to replace it.");
    this.name = "PlantQrReplacementLockedError";
  }
}

export class PlantQrDemoDisabledError extends Error {
  constructor() {
    super("Report QR generation is unavailable in demo mode.");
    this.name = "PlantQrDemoDisabledError";
  }
}

export async function verifyPlantToken(input: {
  plantId: string;
  /** One type, or several accepted types checked in a single lookup. */
  type: PlantAccessTokenType | PlantAccessTokenType[];
  token: string;
  /** Keep a sealed copy of a valid token the server does not hold yet (QR codes created before copies existed). */
  rememberValue?: boolean;
}) {
  const tokenHash = hashAccessToken(input.token);

  const record = await prisma.plantAccessToken.findFirst({
    where: {
      plantId: input.plantId,
      type: Array.isArray(input.type) ? { in: input.type } : input.type,
      tokenHash,
      isActive: true,
      revokedAt: null,
    },
  });

  if (record && input.rememberValue && !record.tokenCiphertext) {
    await rememberTokenValue(record.id, input.token);
  }

  return record;
}

// Best effort: the public form and the admin page never fail because the copy could not be stored.
async function rememberTokenValue(tokenId: string, token: string) {
  try {
    await prisma.plantAccessToken.updateMany({
      where: { id: tokenId, tokenCiphertext: null },
      data: { tokenCiphertext: sealPlantToken(token) },
    });
  } catch (error) {
    const { logger } = await import("@/lib/logger");
    logger.warn(
      { tokenId, errorName: error instanceof Error ? error.name : "UnknownError" },
      "plant access token copy not stored",
    );
  }
}

/**
 * Creates the plant's first QR of this type, or replaces the active one when the plant turned on
 * "Allow replacing the QR" for this type. That switch turns itself off after the replacement.
 */
export async function regeneratePlantToken(input: {
  plantId: string;
  type: PlantAccessTokenType;
  actorUserId: string;
}) {
  if (input.type === PlantAccessTokenType.REPORT && env.DEMO_MODE) {
    throw new PlantQrDemoDisabledError();
  }

  return prisma.$transaction(async (tx) => {
    // One generation per plant at a time, so two clicks cannot revoke each other's new QR.
    await tx.$queryRaw`SELECT "id" FROM "Plant" WHERE "id" = ${input.plantId} FOR UPDATE`;

    const activeWhere = { plantId: input.plantId, type: input.type, isActive: true, revokedAt: null };
    const activeCount = await tx.plantAccessToken.count({ where: activeWhere });
    const replacement = await readQrReplacement(tx, input.plantId);
    const replacing = activeCount > 0;

    if (replacing && !replacement[input.type]) {
      throw new PlantQrReplacementLockedError();
    }

    if (replacing) {
      await tx.plantAccessToken.updateMany({
        where: activeWhere,
        data: { isActive: false, revokedAt: new Date() },
      });
    }

    // The switch allows one generation: it never outlives the QR it was turned on for.
    if (replacement[input.type]) {
      await writeQrReplacement(tx, input.plantId, { ...replacement, [input.type]: false });
    }

    const tokenValue = generateAccessTokenValue();
    const token = await tx.plantAccessToken.create({
      data: {
        plantId: input.plantId,
        type: input.type,
        tokenHash: hashAccessToken(tokenValue),
        tokenCiphertext: sealPlantToken(tokenValue),
        createdBy: input.actorUserId,
        isActive: true,
      },
    });
    await writeAuditLog({
      entityType: "PlantAccessToken",
      entityId: token.id,
      action: replacing ? "REGENERATE" : "CREATE",
      actorUserId: input.actorUserId,
      plantId: input.plantId,
      diff: { after: { type: input.type, isActive: true }, fieldsChanged: ["tokenHash", "isActive"] },
    }, tx);

    return { token: tokenValue, createdAt: token.createdAt, replaced: replacing };
  });
}
