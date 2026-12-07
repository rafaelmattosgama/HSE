import { describe, expect, it } from "vitest";
import { CommunicationStatus, LeaveClassification, RoleCode } from "@prisma/client";
import { calculateLeaveFields, canCloseAction, initialStatusForCommunicationCreation, isKpiEligibleStatus, nextStatusAfterValidation } from "@/lib/services/workflow";

const TZ = "Europe/Lisbon";
const event = new Date("2026-01-01T10:00:00.000Z");
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("calculateLeaveFields", () => {
  it("counts calendar days excluding the accident day (return on day 5 → 3 days)", () => {
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-01-05"), timeZone: TZ }))
      .toEqual({ hasLeave: true, leaveOngoing: false, lostDays: 3, classification: LeaveClassification.MINOR });
  });
  it("return on the next day is no leave", () => {
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-01-02"), timeZone: TZ }))
      .toEqual({ hasLeave: false, leaveOngoing: false, lostDays: 0, classification: null });
  });
  it("29 days is MINOR, 30 days is SERIOUS", () => {
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-01-31"), timeZone: TZ }).classification)
      .toBe(LeaveClassification.MINOR); // 29
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-02-01"), timeZone: TZ }))
      .toMatchObject({ lostDays: 30, classification: LeaveClassification.SERIOUS });
  });
  it("ongoing leave counts days until today and becomes SERIOUS after 30 days", () => {
    const ongoing = { eventDatetime: event, expectedReturnDate: day("2026-01-20"), timeZone: TZ };
    expect(calculateLeaveFields({ ...ongoing, now: new Date("2026-01-05T12:00:00.000Z") }))
      .toEqual({ hasLeave: true, leaveOngoing: true, lostDays: 4, classification: LeaveClassification.MINOR });
    expect(calculateLeaveFields({ ...ongoing, now: new Date("2026-01-31T12:00:00.000Z") }))
      .toMatchObject({ lostDays: 30, classification: LeaveClassification.SERIOUS });
  });
  it("ongoing leave on the accident day is MINOR with 0 days", () => {
    expect(calculateLeaveFields({ eventDatetime: event, expectedReturnDate: day("2026-01-10"), timeZone: TZ, now: new Date("2026-01-01T20:00:00.000Z") }))
      .toEqual({ hasLeave: true, leaveOngoing: true, lostDays: 0, classification: LeaveClassification.MINOR });
  });
  it("actual return wins over expected return", () => {
    expect(calculateLeaveFields({ eventDatetime: event, expectedReturnDate: day("2026-03-01"), returnDate: day("2026-01-05"), timeZone: TZ }).lostDays).toBe(3);
  });
  it("no dates means no leave", () => {
    expect(calculateLeaveFields({ eventDatetime: event, timeZone: TZ }))
      .toEqual({ hasLeave: false, leaveOngoing: false, lostDays: 0, classification: null });
  });
  it("keeps legacy manual lost days when there are no dates", () => {
    expect(calculateLeaveFields({ eventDatetime: event, legacyLostDays: 45, timeZone: TZ }))
      .toEqual({ hasLeave: true, leaveOngoing: false, lostDays: 45, classification: LeaveClassification.SERIOUS });
    expect(calculateLeaveFields({ eventDatetime: event, legacyLostDays: 0, timeZone: TZ }).classification).toBeNull();
  });
  it("fatal keeps previous lost days and is FATAL", () => {
    expect(calculateLeaveFields({ eventDatetime: event, isFatal: true, previousLostDays: 7, timeZone: TZ }))
      .toEqual({ hasLeave: false, leaveOngoing: false, lostDays: 7, classification: LeaveClassification.FATAL });
  });
  it("uses the plant timezone for the accident day (23:30 Lisbon summer = next UTC day boundary)", () => {
    // 2026-07-01T22:30Z is 2026-07-01 23:30 in Lisbon (UTC+1): accident day is 1 July
    expect(calculateLeaveFields({ eventDatetime: new Date("2026-07-01T22:30:00.000Z"), returnDate: day("2026-07-05"), timeZone: TZ }).lostDays).toBe(3);
    // 2026-07-01T23:30Z is 2 July 00:30 in Lisbon: accident day is 2 July
    expect(calculateLeaveFields({ eventDatetime: new Date("2026-07-01T23:30:00.000Z"), returnDate: day("2026-07-05"), timeZone: TZ }).lostDays).toBe(2);
  });
});

describe("workflow", () => {
  it("validates status transitions", () => {
    expect(nextStatusAfterValidation({ isValid: true, preferredStatus: CommunicationStatus.REJECTED })).toBe(
      CommunicationStatus.VALID_OPEN,
    );
    expect(nextStatusAfterValidation({ isValid: false, preferredStatus: CommunicationStatus.INVALID })).toBe(
      CommunicationStatus.INVALID,
    );
    expect(nextStatusAfterValidation({ isValid: false })).toBe(CommunicationStatus.REJECTED);
  });

  it("skips validation queue for communications created by N3", () => {
    expect(initialStatusForCommunicationCreation(RoleCode.N3_SAFETY)).toBe(CommunicationStatus.VALID_OPEN);
    expect(initialStatusForCommunicationCreation(RoleCode.N4_SUPERVISOR)).toBe(CommunicationStatus.SUBMITTED);
  });

  it("filters KPI statuses", () => {
    expect(isKpiEligibleStatus(CommunicationStatus.VALID_OPEN)).toBe(true);
    expect(isKpiEligibleStatus(CommunicationStatus.ONGOING)).toBe(true);
    expect(isKpiEligibleStatus(CommunicationStatus.CLOSED)).toBe(true);
    expect(isKpiEligibleStatus(CommunicationStatus.SUBMITTED)).toBe(false);
  });

  it("requires comment to close action and keeps evidence optional", () => {
    expect(canCloseAction({ closureComment: "done", evidenceCount: 1 })).toBe(true);
    expect(canCloseAction({ closureComment: "", evidenceCount: 1 })).toBe(false);
    expect(canCloseAction({ closureComment: "done", evidenceCount: 0 })).toBe(true);
  });
});
