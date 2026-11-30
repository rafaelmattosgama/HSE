import { beforeEach, describe, expect, it, vi } from "vitest";

const queueMock = vi.hoisted(() => ({
  getJobs: vi.fn(async () => [] as unknown[]),
  add: vi.fn(async () => ({ id: "11" })),
  getJob: vi.fn(),
}));
const redisMock = vi.hoisted(() => ({
  set: vi.fn(async () => "OK" as string | null),
  eval: vi.fn(async () => 1),
}));
const makeJob = (id: string) => ({ id, remove: vi.fn(async () => undefined) });
const appQueues = vi.hoisted(() => [0, 1].map(() => ({
  getWaiting: vi.fn(),
  getDelayed: vi.fn(),
  clean: vi.fn(async () => []),
})));
vi.mock("@/jobs/queues", () => ({ systemBackupQueue: queueMock, APP_QUEUES: appQueues }));
vi.mock("@/lib/backup/redis", () => ({ getReadyBackupRedis: async () => redisMock }));

import { resetQueuesAfterRestore } from "@/jobs/reset-queues";
import { describeBackupJob, enqueueBackupJob, findLatestCompletedExportJob, findLatestRestoreJob } from "@/lib/backup/backup-jobs";
import { openBackupSecret, sealBackupSecret } from "@/lib/backup/job-secret";

beforeEach(() => {
  queueMock.getJobs.mockReset();
  queueMock.getJobs.mockResolvedValue([]);
  queueMock.add.mockClear();
  redisMock.set.mockReset();
  redisMock.set.mockResolvedValue("OK");
  redisMock.eval.mockClear();
});

describe("backup job secret", () => {
  it("seals and opens the password", () => {
    const sealed = sealBackupSecret("my-backup-password");
    expect(sealed).not.toContain("my-backup-password");
    expect(openBackupSecret(sealed)).toBe("my-backup-password");
  });

  it("refuses a tampered secret", () => {
    const sealed = Buffer.from(sealBackupSecret("my-backup-password"), "base64");
    sealed[sealed.length - 1] ^= 1;
    expect(() => openBackupSecret(sealed.toString("base64"))).toThrow();
  });
});

describe("backup jobs", () => {
  it("enqueues without the plain password, under a redis lock released by token", async () => {
    const id = await enqueueBackupJob({ kind: "export", actorUserId: "u1", actorEmail: "n0@example.com", password: "my-backup-password" });
    expect(id).toBe("11");
    const [name, data, options] = queueMock.add.mock.calls[0] as unknown as [string, Record<string, unknown>, Record<string, unknown>];
    expect(name).toBe("export");
    expect(JSON.stringify(data)).not.toContain("my-backup-password");
    expect(openBackupSecret(data.sealedPassword as string)).toBe("my-backup-password");
    expect(options).toMatchObject({ attempts: 1 });

    const setArgs = redisMock.set.mock.calls[0] as unknown as unknown[];
    expect(setArgs[0]).toBe("maxsafety:backup-lock");
    expect(setArgs.slice(2)).toEqual(["EX", 30, "NX"]);
    const token = setArgs[1];
    expect(redisMock.eval).toHaveBeenCalledTimes(1);
    expect((redisMock.eval.mock.calls[0] as unknown as unknown[]).slice(1)).toEqual([1, "maxsafety:backup-lock", token]);
  });

  it("refuses a second operation while one is active and releases the lock", async () => {
    queueMock.getJobs.mockResolvedValue([{ id: "3" }]);
    await expect(enqueueBackupJob({ kind: "export", actorUserId: "u1", actorEmail: null, password: "my-backup-password" }))
      .rejects.toMatchObject({ code: "BACKUP_BUSY" });
    expect(redisMock.eval).toHaveBeenCalledTimes(1);
  });

  it("refuses when the redis lock is already held", async () => {
    redisMock.set.mockResolvedValue(null);
    await expect(enqueueBackupJob({ kind: "export", actorUserId: "u1", actorEmail: null, password: "my-backup-password" }))
      .rejects.toMatchObject({ code: "BACKUP_BUSY" });
    expect(queueMock.add).not.toHaveBeenCalled();
    expect(redisMock.eval).not.toHaveBeenCalled();
  });

  it("splits the error code from the failed reason", async () => {
    const view = await describeBackupJob({
      id: "5", data: { kind: "restore" }, progress: { phase: "verifying" }, returnvalue: null, timestamp: 0,
      failedReason: "BACKUP_DECRYPT_FAILED: Palavra-passe errada.", getState: async () => "failed",
    } as never);
    expect(view).toMatchObject({ id: "5", kind: "restore", state: "failed", errorCode: "BACKUP_DECRYPT_FAILED", error: "Palavra-passe errada." });
  });

  it("maps a stalled job (worker crash, no code prefix) to BACKUP_JOB_INTERRUPTED", async () => {
    const view = await describeBackupJob({
      id: "6", data: { kind: "restore" }, progress: { phase: "restoring-database" }, returnvalue: null, timestamp: 0,
      failedReason: "job stalled more than allowable limit", getState: async () => "failed",
    } as never);
    expect(view).toMatchObject({ state: "failed", errorCode: "BACKUP_JOB_INTERRUPTED", error: "job stalled more than allowable limit" });
  });

  it("leaves other uncoded failures without a code", async () => {
    const view = await describeBackupJob({
      id: "7", data: { kind: "export" }, progress: null, returnvalue: null, timestamp: 0,
      failedReason: "pg_dump failed", getState: async () => "failed",
    } as never);
    expect(view).toMatchObject({ errorCode: null, error: "pg_dump failed" });
  });
});

describe("findLatestCompletedExportJob", () => {
  const completed = (id: string, kind: string, finishedOn: number) => ({
    id, data: { kind }, finishedOn, progress: 0, returnvalue: { kind, fileName: "f.mxbk", size: 1 }, timestamp: finishedOn, getState: async () => "completed",
  });

  it("returns the newest export finished within 24 h", async () => {
    const now = Date.now();
    queueMock.getJobs.mockResolvedValue([
      completed("9", "restore", now - 1_000),
      completed("8", "export", now - 3_600_000),
      completed("7", "export", now - 7_200_000),
    ]);
    expect(await findLatestCompletedExportJob()).toMatchObject({ id: "8", kind: "export", state: "completed" });
  });

  it("returns null when the newest export is older than 24 h", async () => {
    queueMock.getJobs.mockResolvedValue([completed("8", "export", Date.now() - 25 * 3_600_000)]);
    expect(await findLatestCompletedExportJob()).toBeNull();
  });
});

describe("findLatestRestoreJob", () => {
  const finished = (id: string, kind: string, state: "completed" | "failed", finishedOn: number) => ({
    id, data: { kind }, finishedOn, progress: { phase: "restoring-attachments" }, returnvalue: null, timestamp: finishedOn,
    failedReason: state === "failed" ? "boom" : undefined, getState: async () => state,
  });

  it("returns the newest failed or completed restore finished within 24 h", async () => {
    const now = Date.now();
    queueMock.getJobs.mockResolvedValue([
      finished("9", "export", "completed", now - 1_000),
      finished("8", "restore", "completed", now - 7_200_000),
      finished("7", "restore", "failed", now - 3_600_000),
    ]);
    expect(await findLatestRestoreJob(now)).toMatchObject({ id: "7", kind: "restore", state: "failed", error: "boom" });
    const states = (queueMock.getJobs.mock.calls[0] as unknown as unknown[])[0];
    expect(states).toEqual(expect.arrayContaining(["failed", "completed"]));
  });

  it("returns null when the newest restore is older than 24 h", async () => {
    const now = Date.now();
    queueMock.getJobs.mockResolvedValue([finished("8", "restore", "failed", now - 25 * 3_600_000)]);
    expect(await findLatestRestoreJob(now)).toBeNull();
  });

  it("returns null when there is no restore job", async () => {
    queueMock.getJobs.mockResolvedValue([finished("9", "export", "completed", Date.now())]);
    expect(await findLatestRestoreJob()).toBeNull();
  });
});

describe("resetQueuesAfterRestore resilience", () => {
  it("ignores a job that cannot be removed and keeps going", async () => {
    const locked = { id: "30", remove: vi.fn(async () => { throw new Error("Could not remove job 30: it is locked"); }) };
    const other = makeJob("31");
    appQueues.forEach((queue) => {
      queue.getWaiting.mockResolvedValue([locked, other]);
      queue.getDelayed.mockResolvedValue([]);
    });
    await expect(resetQueuesAfterRestore()).resolves.toBeUndefined();
    expect(other.remove).toHaveBeenCalled();
  });
});

describe("resetQueuesAfterRestore", () => {
  it("removes waiting and delayed one-off jobs one by one but keeps schedulers", async () => {
    const perQueue = appQueues.map(() => ({
      waiting: [makeJob("21"), makeJob("repeat:w:1")],
      delayed: [makeJob("repeat:sched:1"), makeJob("17")],
    }));
    appQueues.forEach((queue, i) => {
      queue.getWaiting.mockResolvedValue(perQueue[i].waiting);
      queue.getDelayed.mockResolvedValue(perQueue[i].delayed);
    });
    await resetQueuesAfterRestore();
    perQueue.forEach((jobs, i) => {
      expect(jobs.waiting[0].remove).toHaveBeenCalled();
      expect(jobs.waiting[1].remove).not.toHaveBeenCalled();
      expect(jobs.delayed[0].remove).not.toHaveBeenCalled();
      expect(jobs.delayed[1].remove).toHaveBeenCalled();
      expect(appQueues[i].clean).toHaveBeenCalledWith(0, 10_000, "failed");
    });
  });
});
