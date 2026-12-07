import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  groupBy: vi.fn(),
  findUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    communication: { count: mocks.count, groupBy: mocks.groupBy },
    safetyKpiMonthlyInput: { findUnique: mocks.findUnique },
  },
}));

import { KpiService } from "@/lib/services/kpi-service";

describe("KpiService.getMonthlyKpis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.count.mockResolvedValue(9);
    mocks.findUnique.mockResolvedValue({ hoursWorked: 100 });
  });

  it("groups by type and classification and counts unclassified accidents as FIRST_AID", async () => {
    mocks.groupBy.mockResolvedValue([
      { type: "ACCIDENT", classification: null, _count: 2 },
      { type: "ACCIDENT", classification: "MINOR", _count: 1 },
      { type: "FIRST_AID", classification: null, _count: 3 },
      { type: "NEAR_MISS", classification: null, _count: 4 },
    ]);

    const result = await KpiService.getMonthlyKpis("plant-1", 2026, 3);

    expect(mocks.groupBy.mock.calls[0][0].by).toEqual(["type", "classification"]);
    expect(result.byType).toEqual(
      expect.arrayContaining([
        { type: "ACCIDENT", _count: 1 },
        { type: "FIRST_AID", _count: 5 },
        { type: "NEAR_MISS", _count: 4 },
      ]),
    );
    expect(result.byType).toHaveLength(3);
    expect(result.totalValidEvents).toBe(9);
    expect(result.hoursWorked).toBe(100);
  });
});
