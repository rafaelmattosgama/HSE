// Where "/app" leads: shared by the secure layout (logo link) and app/(secure)/app/page.tsx.
import { RoleCode } from "@prisma/client";
import { ALL_PLANTS_SCOPE } from "@/lib/plant-scope";

type PlantRoleEntry = { plantCode: string | null; role: RoleCode };

export function resolveAppHome(plantRoles: PlantRoleEntry[], lastPlant: string | undefined) {
  const availablePlantCodes = plantRoles.map((entry) => entry.plantCode).filter((code): code is string => Boolean(code));
  const primaryPlantCode =
    lastPlant && availablePlantCodes.includes(lastPlant)
      ? lastPlant
      : plantRoles.find((entry) => entry.plantCode)?.plantCode ?? undefined;
  const hasN0Role = plantRoles.some((entry) => entry.role === RoleCode.N0_ADMIN);
  const hasN1Role = plantRoles.some((entry) => entry.role === RoleCode.N1_CORPORATE);
  // N0 and N1 are global (no plant): N0 lands on settings, N1 on the corporate view.
  const homeHref = lastPlant === ALL_PLANTS_SCOPE && availablePlantCodes.length > 1
    ? "/app/all/communications"
    : primaryPlantCode
      ? `/app/${primaryPlantCode}/dashboards`
      : hasN0Role
        ? "/app/settings"
        : "/app/corporate";
  return { availablePlantCodes, primaryPlantCode, hasN0Role, hasN1Role, homeHref };
}
