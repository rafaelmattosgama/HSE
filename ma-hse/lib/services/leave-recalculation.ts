import type { LeaveClassification } from "@prisma/client";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { calculateLeaveFields, type LeaveFields } from "@/lib/services/workflow";

export type LeaveRow = {
  id: string;
  plantId: string;
  eventDatetime: Date;
  expectedReturnDate: Date | null;
  returnDate: Date | null;
  isFatal: boolean | null;
  initialLostDays: number | null;
  hasLeave: boolean | null;
  lostDays: number | null;
  classification: LeaveClassification | null;
};

export type LeaveChange = {
  id: string;
  before: Pick<LeaveRow, "hasLeave" | "lostDays" | "classification">;
  after: Pick<LeaveFields, "hasLeave" | "lostDays" | "classification">;
};

export function planLeaveChanges(rows: LeaveRow[], timeZoneByPlant: Map<string, string>, now: Date): LeaveChange[] {
  const changes: LeaveChange[] = [];
  for (const row of rows) {
    const fields = calculateLeaveFields({
      eventDatetime: row.eventDatetime,
      expectedReturnDate: row.expectedReturnDate,
      returnDate: row.returnDate,
      isFatal: row.isFatal,
      legacyLostDays: row.initialLostDays,
      previousLostDays: row.lostDays,
      timeZone: timeZoneByPlant.get(row.plantId) ?? "UTC",
      now,
    });
    if (
      fields.hasLeave !== row.hasLeave ||
      fields.lostDays !== row.lostDays ||
      fields.classification !== row.classification
    ) {
      changes.push({
        id: row.id,
        before: { hasLeave: row.hasLeave, lostDays: row.lostDays, classification: row.classification },
        after: { hasLeave: fields.hasLeave, lostDays: fields.lostDays, classification: fields.classification },
      });
    }
  }
  return changes;
}

/**
 * Accidents that, after recalculation, have no classification — under the "no leave = first aid"
 * rule they count as first aid. Includes rows that do not change (already stored without leave).
 */
export function listAccidentsWithoutLeave(rows: LeaveRow[], changes: LeaveChange[]): LeaveRow[] {
  const afterById = new Map(changes.map((change) => [change.id, change.after]));
  return rows.filter((row) => (afterById.has(row.id) ? afterById.get(row.id)!.classification : row.classification) === null);
}

export async function recalculateOngoingLeaves(plantId: string, now: Date = new Date()) {
  const plant = await prisma.plant.findUnique({ where: { id: plantId }, select: { timezone: true } });
  const timeZone = plant?.timezone ?? "UTC";
  const rows = await prisma.communication.findMany({
    where: { plantId, type: "ACCIDENT", expectedReturnDate: { not: null }, returnDate: null },
    select: {
      id: true,
      plantId: true,
      eventDatetime: true,
      expectedReturnDate: true,
      returnDate: true,
      isFatal: true,
      initialLostDays: true,
      hasLeave: true,
      lostDays: true,
      classification: true,
    },
  });

  const changes = planLeaveChanges(rows, new Map([[plantId, timeZone]]), now);
  const rowById = new Map(rows.map((row) => [row.id, row]));
  let updated = 0;
  let failed = 0;
  for (const change of changes) {
    try {
      const row = rowById.get(change.id)!;
      // Guard against overwriting a concurrent S-EWO save: only update if the dates are unchanged.
      const { count } = await prisma.communication.updateMany({
        where: { id: change.id, returnDate: null, expectedReturnDate: row.expectedReturnDate },
        data: {
          hasLeave: change.after.hasLeave,
          lostDays: change.after.lostDays,
          classification: change.after.classification,
        },
      });
      if (count > 0) updated += 1;
    } catch (error) {
      failed += 1;
      logger.error({ err: error, plantId, communicationId: change.id }, "leave_recalculation_update_failed");
    }
  }

  const result = { checked: rows.length, updated, failed };
  logger.info({ plantId, ...result }, "leave_recalculation_done");
  return result;
}
