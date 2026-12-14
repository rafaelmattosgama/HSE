import { RoleCode } from "@prisma/client";
import { redirect } from "next/navigation";
import { getRequestSession } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { PlantMonthlyInputsForm } from "@/components/feature/plant-monthly-inputs-form";
import { SYSTEM_PARAMETER_KEYS } from "@/lib/constants";
import { getServerUiDictionary } from "@/lib/server-ui-language";
import { resolveMonthlyInputLayout } from "@/lib/services/monthly-input-layout";
import { buildMonthlyInputRows } from "@/lib/services/monthly-inputs";
import { AppHero } from "@/components/ui/app-surface";
import { plantPageMetadata } from "@/lib/page-metadata";

export const generateMetadata = plantPageMetadata("monthlyInputs");

export default async function PlantMonthlyInputsPage({
  params,
}: {
  params: Promise<{ plant: string }>;
}) {
  const { plant } = await params;
  const session = await getRequestSession();

  if (!session?.user) {
    redirect("/login");
  }

  const allowed = session.user.plantRoles.some(
    (entry) =>
      (entry.plantCode === plant || entry.role === RoleCode.N0_ADMIN || entry.role === RoleCode.N1_CORPORATE) &&
      (entry.role === RoleCode.N0_ADMIN ||
        entry.role === RoleCode.N1_CORPORATE ||
        entry.role === RoleCode.N2_PLANT_MANAGER ||
        entry.role === RoleCode.N3_SAFETY),
  );

  if (!allowed) {
    redirect(`/app/${plant}/dashboards`);
  }

  const plantRow = await prisma.plant.findUniqueOrThrow({
    where: { code: plant },
  });
  const ui = await getServerUiDictionary({
    userLanguage: session.user.language,
    plantLanguage: plantRow.defaultLanguage,
  });

  const year = new Date().getUTCFullYear();
  const [rows, kpiRows, layoutParameter, customRowsParameter] = await prisma.$transaction([
    prisma.plantMonthlyInput.findMany({
      where: {
        plantId: plantRow.id,
        year,
      },
      orderBy: {
        month: "asc",
      },
    }),
    prisma.safetyKpiMonthlyInput.findMany({
      where: {
        plantId: plantRow.id,
        year,
      },
      orderBy: {
        month: "asc",
      },
    }),
    prisma.systemParameter.findUnique({
      where: {
        plantId_key: {
          plantId: plantRow.id,
          key: SYSTEM_PARAMETER_KEYS.MONTHLY_INPUTS_LAYOUT,
        },
      },
    }),
    prisma.systemParameter.findUnique({
      where: {
        plantId_key: {
          plantId: plantRow.id,
          key: `${SYSTEM_PARAMETER_KEYS.MONTHLY_INPUTS_LAYOUT}_${year}_ROWS`,
        },
      },
    }),
  ]);

  const months = buildMonthlyInputRows(rows, kpiRows);
  const { indicatorConfig, customRows } = resolveMonthlyInputLayout(
    layoutParameter?.valueJson,
    customRowsParameter?.valueJson,
  );

  return (
    <>
      <AppHero
        eyebrow={plantRow.name}
        title={ui.modules.monthlyInputs}
        description="Monthly operational, safety and environmental inputs with the same visual system used by the dashboards."
      />

      <PlantMonthlyInputsForm
        plantCode={plant}
        initialYear={year}
        initialMonths={months}
        initialIndicatorConfig={indicatorConfig}
        initialCustomRows={customRows}
      />
    </>
  );
}
