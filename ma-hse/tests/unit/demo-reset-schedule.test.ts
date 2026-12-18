import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ upsert: vi.fn(async () => undefined), processor: null as null | (() => Promise<void>), run: vi.fn() }));
vi.mock("bullmq", () => ({
  Queue: class Queue { upsertJobScheduler = mocks.upsert; },
  Worker: class Worker {
    on = vi.fn();
    constructor(_name: string, processor: () => Promise<void>) {
      mocks.processor = processor;
    }
  },
}));
vi.mock("@/lib/demo-reset", () => ({
  runDemoReset: mocks.run,
  DemoResetInProgressError: class DemoResetInProgressError extends Error {},
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

import { DemoResetInProgressError } from "@/lib/demo-reset";
import { startDemoResetSchedule, startDemoResetScheduleOrExit } from "@/jobs/demo-reset-schedule";
import { logger } from "@/lib/logger";

describe("nightly demo reset", () => {
  it("schedules the reset at 03:00 Lisbon time and runs it as the scheduler", async () => {
    await startDemoResetSchedule({} as never);
    expect(mocks.upsert).toHaveBeenCalledWith(
      "demo-reset-nightly",
      { pattern: "0 3 * * *", tz: "Europe/Lisbon" },
      { name: "demo-reset", data: {}, opts: { removeOnComplete: 100, removeOnFail: 500 } },
    );
    mocks.run.mockResolvedValue({ durationMs: 1 });
    await mocks.processor!();
    expect(mocks.run).toHaveBeenCalledWith("scheduler");
  });

  it("skips quietly when a reset is already running", async () => {
    await startDemoResetSchedule({} as never);
    mocks.run.mockRejectedValue(new DemoResetInProgressError("busy"));
    await expect(mocks.processor!()).resolves.toBeUndefined();
  });

  it("exits at boot when the schedule cannot be created, so the container restarts", async () => {
    const exit = vi.fn();
    mocks.upsert.mockRejectedValueOnce(new Error("redis down"));
    await startDemoResetScheduleOrExit({} as never, exit);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ err: expect.any(Error) }), "demo reset schedule failed");

    exit.mockClear();
    await startDemoResetScheduleOrExit({} as never, exit);
    expect(exit).not.toHaveBeenCalled();
  });
});
