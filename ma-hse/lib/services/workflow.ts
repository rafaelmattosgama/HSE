import { CommunicationStatus, LeaveClassification, RoleCode } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";

export const SERIOUS_LEAVE_MIN_DAYS = 30;
const DAY_MS = 86_400_000;

export type LeaveFields = {
  hasLeave: boolean;
  leaveOngoing: boolean;
  lostDays: number | null;
  classification: LeaveClassification | null;
};

export function plantDayIndex(date: Date, timeZone: string) {
  const [year, month, dayOfMonth] = formatInTimeZone(date, timeZone, "yyyy-MM-dd").split("-").map(Number);
  return Date.UTC(year, month - 1, dayOfMonth) / DAY_MS;
}

export function dateOnlyDayIndex(date: Date) {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS;
}

function classifyLostDays(lostDays: number) {
  return lostDays < SERIOUS_LEAVE_MIN_DAYS ? LeaveClassification.MINOR : LeaveClassification.SERIOUS;
}

const NO_LEAVE: LeaveFields = { hasLeave: false, leaveOngoing: false, lostDays: 0, classification: null };

function closedLeave(lostDays: number): LeaveFields {
  return lostDays >= 1
    ? { hasLeave: true, leaveOngoing: false, lostDays, classification: classifyLostDays(lostDays) }
    : NO_LEAVE;
}

export function calculateLeaveFields(input: {
  eventDatetime: Date;
  expectedReturnDate?: Date | null;
  returnDate?: Date | null;
  isFatal?: boolean | null;
  legacyLostDays?: number | null;
  previousLostDays?: number | null;
  timeZone: string;
  now?: Date;
}): LeaveFields {
  if (input.isFatal) {
    return { hasLeave: false, leaveOngoing: false, lostDays: input.previousLostDays ?? null, classification: LeaveClassification.FATAL };
  }
  const eventDay = plantDayIndex(input.eventDatetime, input.timeZone);
  if (input.returnDate) {
    return closedLeave(Math.max(0, dateOnlyDayIndex(input.returnDate) - eventDay - 1));
  }
  if (input.expectedReturnDate) {
    const lostDays = Math.max(0, plantDayIndex(input.now ?? new Date(), input.timeZone) - eventDay);
    return { hasLeave: true, leaveOngoing: true, lostDays, classification: classifyLostDays(lostDays) };
  }
  if (typeof input.legacyLostDays === "number") {
    return closedLeave(Math.max(0, input.legacyLostDays));
  }
  return NO_LEAVE;
}

export function nextStatusAfterValidation(input: {
  isValid: boolean;
  preferredStatus?: CommunicationStatus | "VALID_OPEN" | "REJECTED" | "INVALID";
}) {
  if (input.isValid) {
    return CommunicationStatus.VALID_OPEN;
  }

  return input.preferredStatus === CommunicationStatus.INVALID
    ? CommunicationStatus.INVALID
    : CommunicationStatus.REJECTED;
}

export function initialStatusForCommunicationCreation(actorRole?: RoleCode | null) {
  if (actorRole === RoleCode.N3_SAFETY) {
    return CommunicationStatus.VALID_OPEN;
  }

  return CommunicationStatus.SUBMITTED;
}

export function isKpiEligibleStatus(status: CommunicationStatus) {
  const eligible: CommunicationStatus[] = [
    CommunicationStatus.VALID_OPEN,
    CommunicationStatus.ONGOING,
    CommunicationStatus.CLOSED,
  ];
  return eligible.includes(status);
}

export function canCloseAction(input: {
  closureComment?: string | null;
  evidenceCount: number;
}) {
  return Boolean(input.closureComment?.trim().length);
}
