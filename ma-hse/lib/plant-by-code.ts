import { cache } from "react";
import { prisma } from "@/lib/prisma";

/**
 * A plant row by code, read once per request: the plant layout and the page render together
 * and both need it. Outside a React server render (tests, route handlers) `cache` does not
 * memoise and this is a plain query.
 */
export const getPlantByCode = cache((code: string) => prisma.plant.findUnique({ where: { code } }));

/** Like `getPlantByCode`, for pages that cannot render without the plant. */
export async function getPlantByCodeOrThrow(code: string) {
  const plant = await getPlantByCode(code);
  if (!plant) {
    throw new Error(`Plant not found: ${code}`);
  }
  return plant;
}
