import { CommunicationType } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  prisma: {
    sEWO: { findFirst: vi.fn() },
    communication: { update: vi.fn() },
  },
}));
const auditMock = vi.hoisted(() => ({
  buildDiff: vi.fn(() => ({})),
  writeAuditLog: vi.fn(),
}));

vi.mock("@/lib/prisma", () => prismaMock);
vi.mock("@/lib/audit", () => auditMock);
vi.mock("@/lib/env", () => ({ env: { APP_URL: "http://localhost:3000" } }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/public-report", () => ({
  getLocalizedBodyPartName: vi.fn(),
  getLocalizedInjuryTypeName: vi.fn(),
}));
vi.mock("@/lib/services/notification-service", () => ({ NotificationService: { notifyPlantRoles: vi.fn() } }));
vi.mock("@/lib/services/record-code-service", () => ({ RecordCodeService: { allocateSewoCode: vi.fn() } }));
vi.mock("@/lib/services/sewo-export", () => ({
  SewoExportService: { buildExport: vi.fn(), buildExternalSummaryExport: vi.fn() },
}));
vi.mock("@/lib/services/sewo-recipient-service", () => ({
  listSewoReportRecipients: vi.fn(),
  normalizeSewoReportRecipientLanguage: vi.fn((language: string) => language),
}));
vi.mock("@/src/email/systemEmailHelpers.js", () => ({
  sendSewoSubmittedForValidationEmail: vi.fn(),
  sendSewoValidatedDistributionEmail: vi.fn(),
  sendSewoValidatedSubmitterEmail: vi.fn(),
}));

import { SewaService, SewoValidationError } from "@/lib/services/sewo-service";
import { updateSewoLeaveInput } from "@/lib/validation/dtos";

function communication(overrides: Record<string, unknown> = {}) {
  return {
    id: "comm-1",
    type: CommunicationType.ACCIDENT,
    eventDatetime: new Date("2026-01-01T10:00:00.000Z"),
    isFatal: false,
    lostDays: null,
    expectedReturnDate: null,
    returnDate: null,
    hasLeave: false,
    classification: null,
    ...overrides,
  };
}

function mockSewo(comm: Record<string, unknown> | null) {
  prismaMock.prisma.sEWO.findFirst.mockResolvedValue({
    id: "sewo-1",
    plant: { timezone: "Europe/Lisbon" },
    communication: comm,
  });
}

const base = { sewoId: "sewo-1", plantId: "plant-1", actorUserId: "user-1" };

async function expectError(promise: Promise<unknown>, code: string, status: number) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SewoValidationError);
  expect((error as SewoValidationError).code).toBe(code);
  expect((error as SewoValidationError).status).toBe(status);
}

describe("SewaService.updateLeave", () => {
  beforeEach(() => {
    prismaMock.prisma.communication.update.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("stores the return date, computes lost days and audits", async () => {
    mockSewo(communication());
    const summary = await SewaService.updateLeave({
      ...base,
      payload: { expectedReturnDate: null, returnDate: "2026-01-05" },
    });

    expect(prismaMock.prisma.communication.update).toHaveBeenCalledTimes(1);
    const arg = prismaMock.prisma.communication.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "comm-1" });
    expect(arg.data).toMatchObject({
      returnDate: new Date("2026-01-05T00:00:00.000Z"),
      expectedReturnDate: null,
      hasLeave: true,
      lostDays: 3,
      classification: "MINOR",
    });
    expect(summary).toEqual({
      communicationId: "comm-1",
      expectedReturnDate: null,
      returnDate: "2026-01-05",
      hasLeave: true,
      leaveOngoing: false,
      lostDays: 3,
      classification: "MINOR",
    });
    expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "Communication", entityId: "comm-1", action: "LEAVE_UPDATE" }),
    );
  });

  it("marks leave as ongoing when only the expected return date is set", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-04T12:00:00.000Z"));
    mockSewo(communication());
    const summary = await SewaService.updateLeave({
      ...base,
      payload: { expectedReturnDate: "2026-01-10", returnDate: null },
    });

    expect(summary.leaveOngoing).toBe(true);
    expect(summary.hasLeave).toBe(true);
    expect(summary.expectedReturnDate).toBe("2026-01-10");
    expect(summary.lostDays).toBe(3);
  });

  it("clears the leave when both dates are null", async () => {
    mockSewo(communication({ hasLeave: true, lostDays: 3, classification: "MINOR", returnDate: new Date("2026-01-05T00:00:00.000Z") }));
    const summary = await SewaService.updateLeave({
      ...base,
      payload: { expectedReturnDate: null, returnDate: null },
    });

    expect(summary).toMatchObject({ hasLeave: false, lostDays: 0, classification: null, leaveOngoing: false });
    expect(prismaMock.prisma.communication.update.mock.calls[0][0].data).toMatchObject({
      hasLeave: false,
      lostDays: 0,
      classification: null,
    });
  });

  it("rejects a S-EWO without linked communication", async () => {
    mockSewo(null);
    await expectError(
      SewaService.updateLeave({ ...base, payload: { expectedReturnDate: null, returnDate: "2026-01-05" } }),
      "SEWO_LEAVE_NOT_ACCIDENT",
      400,
    );
  });

  it("rejects a communication that is not an ACCIDENT", async () => {
    mockSewo(communication({ type: CommunicationType.NEAR_MISS }));
    await expectError(
      SewaService.updateLeave({ ...base, payload: { expectedReturnDate: null, returnDate: "2026-01-05" } }),
      "SEWO_LEAVE_NOT_ACCIDENT",
      400,
    );
  });

  it("rejects dates before the accident day", async () => {
    mockSewo(communication());
    await expectError(
      SewaService.updateLeave({ ...base, payload: { expectedReturnDate: null, returnDate: "2025-12-31" } }),
      "SEWO_LEAVE_DATE_BEFORE_EVENT",
      400,
    );
    await expectError(
      SewaService.updateLeave({ ...base, payload: { expectedReturnDate: "2025-12-31", returnDate: null } }),
      "SEWO_LEAVE_DATE_BEFORE_EVENT",
      400,
    );
    expect(prismaMock.prisma.communication.update).not.toHaveBeenCalled();
  });

  it("rejects dates on a fatal communication", async () => {
    mockSewo(communication({ isFatal: true }));
    await expectError(
      SewaService.updateLeave({ ...base, payload: { expectedReturnDate: null, returnDate: "2026-01-05" } }),
      "SEWO_LEAVE_FATAL",
      400,
    );
  });

  it("allows clearing dates on a fatal communication", async () => {
    mockSewo(communication({ isFatal: true }));
    const summary = await SewaService.updateLeave({
      ...base,
      payload: { expectedReturnDate: null, returnDate: null },
    });
    expect(summary.classification).toBe("FATAL");
    expect(summary.hasLeave).toBe(false);
  });

  it("accepts a return date equal to the accident day with zero lost days", async () => {
    mockSewo(communication());
    const summary = await SewaService.updateLeave({
      ...base,
      payload: { expectedReturnDate: null, returnDate: "2026-01-01" },
    });
    expect(summary).toMatchObject({ hasLeave: false, lostDays: 0, classification: null });
  });

  it("keeps legacy initialLostDays when saving null/null on a legacy accident", async () => {
    mockSewo(communication({ initialLostDays: 10 }));
    const summary = await SewaService.updateLeave({
      ...base,
      payload: { expectedReturnDate: null, returnDate: null },
    });
    expect(summary).toMatchObject({ hasLeave: true, lostDays: 10, classification: "MINOR" });
    expect(prismaMock.prisma.communication.update.mock.calls[0][0].data).toMatchObject({
      hasLeave: true,
      lostDays: 10,
      classification: "MINOR",
    });
    const select = prismaMock.prisma.sEWO.findFirst.mock.calls[0][0].select;
    expect(select.communication.select.initialLostDays).toBe(true);
  });

  it("succeeds when the S-EWO status is APPROVED (query does not depend on status)", async () => {
    prismaMock.prisma.sEWO.findFirst.mockResolvedValue({
      id: "sewo-1",
      status: "APPROVED",
      plant: { timezone: "Europe/Lisbon" },
      communication: communication(),
    });
    const summary = await SewaService.updateLeave({
      ...base,
      payload: { expectedReturnDate: null, returnDate: "2026-01-05" },
    });
    expect(summary.lostDays).toBe(3);
    expect(prismaMock.prisma.sEWO.findFirst.mock.calls[0][0].where).not.toHaveProperty("status");
  });

  it("validates leave dates in the DTO", () => {
    const ok = (d: string | null) => updateSewoLeaveInput.safeParse({ expectedReturnDate: null, returnDate: d }).success;
    expect(ok("2026-02-30")).toBe(false);
    expect(ok("2026-13-01")).toBe(false);
    expect(ok("2026-02-28")).toBe(true);
    expect(ok(null)).toBe(true);
  });

  it("returns NOT_FOUND when the S-EWO is deleted or from another plant", async () => {
    prismaMock.prisma.sEWO.findFirst.mockResolvedValue(null);
    await expectError(
      SewaService.updateLeave({ ...base, payload: { expectedReturnDate: null, returnDate: "2026-01-05" } }),
      "NOT_FOUND",
      404,
    );
    expect(prismaMock.prisma.sEWO.findFirst.mock.calls[0][0].where).toEqual({
      id: "sewo-1",
      plantId: "plant-1",
      deletedAt: null,
    });
  });
});
