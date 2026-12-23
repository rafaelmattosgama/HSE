import { PlantAccessTokenType, type Prisma } from "@prisma/client";
import { writeAuditLog } from "@/lib/audit";
import { SYSTEM_PARAMETER_KEYS } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { openPlantToken } from "@/lib/plant-token-crypto";
import {
  DEFAULT_QR_REPLACEMENT,
  type PlantQrReplacement,
  type PlantQrState,
  type PlantQrStates,
} from "@/lib/plant-qr";

function replacementKey(plantId: string) {
  return { plantId_key: { plantId, key: SYSTEM_PARAMETER_KEYS.PLANT_QR_REPLACEMENT } };
}

function normalizeReplacement(value: unknown): PlantQrReplacement {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    [PlantAccessTokenType.REPORT]: raw[PlantAccessTokenType.REPORT] === true,
    [PlantAccessTokenType.KIOSK]: raw[PlantAccessTokenType.KIOSK] === true,
  };
}

/** "Allow replacing the QR" of one plant, per type; off when never set. */
export async function readQrReplacement(client: Prisma.TransactionClient, plantId: string): Promise<PlantQrReplacement> {
  const parameter = await client.systemParameter.findUnique({ where: replacementKey(plantId) });
  return parameter ? normalizeReplacement(parameter.valueJson) : { ...DEFAULT_QR_REPLACEMENT };
}

export async function writeQrReplacement(client: Prisma.TransactionClient, plantId: string, value: PlantQrReplacement) {
  await client.systemParameter.upsert({
    where: replacementKey(plantId),
    create: { plantId, key: SYSTEM_PARAMETER_KEYS.PLANT_QR_REPLACEMENT, valueJson: value },
    update: { valueJson: value },
  });
}

/** What the admin QR card shows for each type. Reads neither the hash nor returns the sealed copy. */
export async function getPlantQrState(plantId: string): Promise<PlantQrStates> {
  const [tokens, replacement] = await Promise.all([
    prisma.plantAccessToken.findMany({
      where: { plantId, isActive: true, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { type: true, createdAt: true, tokenCiphertext: true },
    }),
    readQrReplacement(prisma, plantId),
  ]);

  const stateFor = (type: PlantAccessTokenType): PlantQrState => {
    const active = tokens.filter((row) => row.type === type);
    let token: string | null = null;
    for (const row of active) {
      token = openPlantToken(row.tokenCiphertext);
      if (token) break;
    }
    return {
      type,
      active: active.length > 0,
      createdAt: active[0]?.createdAt.toISOString() ?? null,
      token,
      replacementAllowed: replacement[type],
    };
  };

  return {
    [PlantAccessTokenType.REPORT]: stateFor(PlantAccessTokenType.REPORT),
    [PlantAccessTokenType.KIOSK]: stateFor(PlantAccessTokenType.KIOSK),
  };
}

/** Turns "Allow replacing the QR" on or off for one plant and type, with an audit entry. */
export async function setPlantQrReplacement(input: {
  plantId: string;
  type: PlantAccessTokenType;
  enabled: boolean;
  actorUserId: string;
}): Promise<PlantQrState> {
  await prisma.$transaction(async (tx) => {
    // Same lock as generation, so a toggle never overwrites the switch a replacement just turned off.
    await tx.$queryRaw`SELECT "id" FROM "Plant" WHERE "id" = ${input.plantId} FOR UPDATE`;
    const before = await readQrReplacement(tx, input.plantId);
    await writeQrReplacement(tx, input.plantId, { ...before, [input.type]: input.enabled });
    await writeAuditLog({
      entityType: "PlantQrReplacement",
      entityId: input.plantId,
      action: "UPDATE",
      actorUserId: input.actorUserId,
      plantId: input.plantId,
      diff: {
        before: { [input.type]: before[input.type] },
        after: { [input.type]: input.enabled },
        fieldsChanged: [input.type],
      },
    }, tx);
  });

  return (await getPlantQrState(input.plantId))[input.type];
}
