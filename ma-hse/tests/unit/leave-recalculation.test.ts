import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  plantFindUnique: vi.fn(),
  commFindMany: vi.fn(),
  commUpdateMany: vi.fn(),
  logInfo: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    plant: { findUnique: mocks.plantFindUnique },
    communication: { findMany: mocks.commFindMany, updateMany: mocks.commUpdateMany },
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: mocks.logInfo, error: mocks.logError, warn: vi.fn() } }));

import { listAccidentsWithoutLeave, planLeaveChanges, recalculateOngoingLeaves, type LeaveRow } from "@/lib/services/leave-recalculation";

const TZ = new Map([["p1", "Europe/Lisbon"]]);
const NOW = new Date("2026-12-07T12:00:00Z");

function row(overrides: Partial<LeaveRow>): LeaveRow {
  return {
    id: "c1",
    plantId: "p1",
    eventDatetime: new Date("2026-11-07T10:00:00Z"),
    expectedReturnDate: new Date("2026-12-20T00:00:00Z"),
    returnDate: null,
    isFatal: false,
    initialLostDays: null,
    hasLeave: true,
    lostDays: 30,
    classification: "SERIOUS",
    ...overrides,
  };
}

describe("listAccidentsWithoutLeave", () => {
  it("includes unchanged rows already stored without leave and rows that become unclassified", () => {
    const alreadyNoLeave = row({ id: "a", expectedReturnDate: null, hasLeave: false, lostDays: 0, classification: null });
    const becomesNoLeave = row({ id: "b", expectedReturnDate: null, hasLeave: true, lostDays: 5, classification: "MINOR" });
    const withLeave = row({ id: "c" });
    const rows = [alreadyNoLeave, becomesNoLeave, withLeave];
    const changes = planLeaveChanges(rows, TZ, NOW);
    expect(changes.map((change) => change.id)).not.toContain("a");
    expect(listAccidentsWithoutLeave(rows, changes).map((entry) => entry.id)).toEqual(["a", "b"]);
  });
});

describe("planLeaveChanges", () => {
  it("moves an ongoing leave at 31 days from MINOR to SERIOUS", () => {
    const changes = planLeaveChanges(
      [row({ eventDatetime: new Date("2026-11-06T10:00:00Z"), lostDays: 29, classification: "MINOR" })],
      TZ,
      NOW,
    );
    expect(changes).toEqual([
      {
        id: "c1",
        before: { hasLeave: true, lostDays: 29, classification: "MINOR" },
        after: { hasLeave: true, lostDays: 31, classification: "SERIOUS" },
      },
    ]);
  });

  it("omits rows that are already correct", () => {
    expect(planLeaveChanges([row({})], TZ, NOW)).toEqual([]);
  });

  it("passes legacy and previous lost days to the calculation", () => {
    const changes = planLeaveChanges(
      [row({ expectedReturnDate: null, initialLostDays: 12, hasLeave: false, lostDays: 0, classification: null })],
      TZ,
      NOW,
    );
    expect(changes[0].after).toEqual({ hasLeave: true, lostDays: 12, classification: "MINOR" });

    const fatal = planLeaveChanges(
      [row({ isFatal: true, expectedReturnDate: null, hasLeave: false, lostDays: 5, classification: null })],
      TZ,
      NOW,
    );
    expect(fatal[0].after).toEqual({ hasLeave: false, lostDays: 5, classification: "FATAL" });
  });
});

describe("recalculateOngoingLeaves", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.plantFindUnique.mockResolvedValue({ timezone: "Europe/Lisbon" });
  });

  it("queries ongoing accident leaves of the plant", async () => {
    mocks.commFindMany.mockResolvedValue([]);
    await recalculateOngoingLeaves("p1", NOW);
    expect(mocks.commFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { plantId: "p1", type: "ACCIDENT", expectedReturnDate: { not: null }, returnDate: null },
      }),
    );
  });

  it("updates only changed rows", async () => {
    mocks.commFindMany.mockResolvedValue([
      row({ id: "ok" }),
      row({ id: "chg", eventDatetime: new Date("2026-11-06T10:00:00Z"), lostDays: 29, classification: "MINOR" }),
    ]);
    mocks.commUpdateMany.mockResolvedValue({ count: 1 });
    const result = await recalculateOngoingLeaves("p1", NOW);
    expect(mocks.commUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.commUpdateMany).toHaveBeenCalledWith({
      where: { id: "chg", returnDate: null, expectedReturnDate: new Date("2026-12-20T00:00:00Z") },
      data: { hasLeave: true, lostDays: 31, classification: "SERIOUS" },
    });
    expect(result).toEqual({ checked: 2, updated: 1, failed: 0 });
    expect(mocks.logInfo).toHaveBeenCalledWith({ plantId: "p1", checked: 2, updated: 1, failed: 0 }, "leave_recalculation_done");
  });

  it("counts failures and continues with the next rows", async () => {
    const stale = { eventDatetime: new Date("2026-11-06T10:00:00Z"), lostDays: 29, classification: "MINOR" as const };
    mocks.commFindMany.mockResolvedValue([row({ id: "a", ...stale }), row({ id: "b", ...stale })]);
    mocks.commUpdateMany.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ count: 1 });
    const result = await recalculateOngoingLeaves("p1", NOW);
    expect(mocks.commUpdateMany).toHaveBeenCalledTimes(2);
    expect(mocks.logError).toHaveBeenCalled();
    expect(result).toEqual({ checked: 2, updated: 1, failed: 1 });
  });
  it("skips rows changed concurrently (count 0) without counting them as updated or failed", async () => {
    const stale = { eventDatetime: new Date("2026-11-06T10:00:00Z"), lostDays: 29, classification: "MINOR" as const };
    mocks.commFindMany.mockResolvedValue([row({ id: "a", ...stale })]);
    mocks.commUpdateMany.mockResolvedValue({ count: 0 });
    const result = await recalculateOngoingLeaves("p1", NOW);
    expect(result).toEqual({ checked: 1, updated: 0, failed: 0 });
  });
});
