import { CommunicationStatus } from "@prisma/client";
import { endOfMonth, startOfMonth } from "date-fns";
import { getEffectiveInjuryCategory } from "@/lib/dashboard-pyramid";
import { prisma } from "@/lib/prisma";

const KPI_STATUSES = [CommunicationStatus.VALID_OPEN, CommunicationStatus.ONGOING, CommunicationStatus.CLOSED];

export const KpiService = {
  async getMonthlyKpis(plantId: string, year: number, month: number) {
    const from = startOfMonth(new Date(Date.UTC(year, month - 1, 1)));
    const to = endOfMonth(from);

    const totalValidEvents = await prisma.communication.count({
      where: {
        plantId,
        status: { in: KPI_STATUSES },
        eventDatetime: {
          gte: from,
          lte: to,
        },
      },
    });

    const byTypeRaw = await prisma.communication.groupBy({
      by: ["type", "classification"],
      where: {
        plantId,
        status: { in: KPI_STATUSES },
        eventDatetime: {
          gte: from,
          lte: to,
        },
      },
      _count: true,
    });

    const countsByType = new Map<string, number>();
    for (const row of byTypeRaw) {
      const key = getEffectiveInjuryCategory(row) ?? row.type;
      countsByType.set(key, (countsByType.get(key) ?? 0) + row._count);
    }
    const byType = Array.from(countsByType, ([type, _count]) => ({ type, _count }));

    const hoursWorked = await prisma.safetyKpiMonthlyInput.findUnique({
      where: {
        plantId_year_month: {
          plantId,
          year,
          month,
        },
      },
    });

    return {
      totalValidEvents,
      byType,
      hoursWorked: Number(hoursWorked?.hoursWorked ?? 0),
      period: {
        year,
        month,
      },
    };
  },
};