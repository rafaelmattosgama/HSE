import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const envState = vi.hoisted(() => ({ DATABASE_URL: "postgresql://ehs:ehs@localhost:5433/ehs", APP_ENV: "development" as "development" | "production" }));
vi.mock("@/lib/env", () => ({ env: envState }));

const pg = vi.hoisted(() => ({
  dropDatabaseIfExists: vi.fn(async (name: string) => { calls.push(`drop:${name}`); }),
  createDatabaseLike: vi.fn(async (name: string, like: string) => { calls.push(`create:${name}<${like}`); }),
  restoreDumpInto: vi.fn(async (_dump: string, name: string) => { calls.push(`pg_restore:${name}`); }),
  runMigrateDeploy: vi.fn(async (url: string) => { calls.push(`migrate:${new URL(url).pathname}`); }),
  swapDatabases: vi.fn(async (input: { live: string; restored: string; previous: string }) => { calls.push(`swap:${input.restored}->${input.live}->${input.previous}`); }),
}));
vi.mock("@/lib/backup/pg-tools", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/pg-tools")>("@/lib/backup/pg-tools");
  return { parseDatabaseUrl: actual.parseDatabaseUrl, databaseUrlFor: actual.databaseUrlFor, ...pg };
});

const storage = vi.hoisted(() => ({
  BACKUP_KEYS: { preRestore: "pre-restore/latest.mxbk" },
  uploadFileToBackupBucket: vi.fn(async (key: string) => { calls.push(`upload:${key}`); }),
  putAttachmentObject: vi.fn(async (key: string) => { calls.push(`put:${key}`); }),
  listAttachmentObjects: vi.fn(async () => [{ key: "keep/a.jpg", size: 3 }, { key: "extra/new.jpg", size: 1 }]),
  deleteAttachmentObjects: vi.fn(async (keys: string[]) => { calls.push(`delete:${keys.join(",")}`); }),
}));
vi.mock("@/lib/backup/backup-storage", () => storage);
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/backup/maintenance", () => ({ startMaintenance: vi.fn(), stopMaintenance: vi.fn() }));
vi.mock("@/lib/backup/platform-flags", () => ({ invalidateAllSessions: vi.fn(), disableOutboundEmail: vi.fn(), enableOutboundEmail: vi.fn() }));

vi.mock("@/lib/backup/export-service", () => ({
  createBackupFile: vi.fn(async ({ workDir }: { workDir: string }) => {
    calls.push("pre-restore-backup");
    const { mkdir, writeFile: write } = await import("node:fs/promises");
    await mkdir(workDir, { recursive: true });
    const filePath = path.join(workDir, "backup.mxbk");
    await write(filePath, "x");
    return { filePath, size: 10, summary: {} };
  }),
}));

vi.mock("@/lib/backup/format", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/format")>("@/lib/backup/format");
  return { ...actual, listAppMigrations: vi.fn(async () => ["20260101000000_init", "20260201000000_next"]) };
});

const prismaMock = vi.hoisted(() => ({
  $disconnect: vi.fn(async () => { calls.push("disconnect"); }),
  user: { findUnique: vi.fn(async () => null) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/audit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audit")>("@/lib/audit");
  return { buildDiff: actual.buildDiff, writeAuditLog: vi.fn(async (input: { action: string }) => { calls.push(`audit:${input.action}`); }) };
});

import { writeBackupArchive } from "@/lib/backup/archive";
import { encryptStreamToFile } from "@/lib/backup/crypto";
import { startMaintenance, stopMaintenance } from "@/lib/backup/maintenance";
import { disableOutboundEmail, enableOutboundEmail, invalidateAllSessions } from "@/lib/backup/platform-flags";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";
import { logger } from "@/lib/logger";

const PASSWORD = "restore-password-1";
let dir: string;

async function makeBackup(migrations = ["20260101000000_init"]) {
  const dump = path.join(dir, "src.dump");
  await writeFile(dump, "PGDMP-fake");
  const archive = writeBackupArchive({
    summary: {
      formatVersion: 1, appVersion: null, sourceEnvironment: "production", createdAt: "2026-11-20T10:00:00.000Z",
      createdByEmail: "n0@example.com", migrations, counts: { plants: 1 }, objectCount: 1, objectBytes: 3,
    },
    databaseDumpPath: dump,
    objects: [{ key: "keep/a.jpg", size: 3 }],
    openObject: async () => ({ body: Readable.from([Buffer.from("abc")]), contentType: "image/jpeg" }),
  });
  const file = path.join(dir, "in.mxbk");
  await encryptStreamToFile(archive, file, PASSWORD);
  return file;
}

function run(file: string, password = PASSWORD) {
  return restoreFromBackupFile({
    encryptedFilePath: file, password, actorUserId: "n0-user", actorEmail: "n0@example.com", jobId: "9",
    workDir: path.join(dir, "work"), resetQueues: async () => { calls.push("reset-queues"); },
  });
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-restore-"));
  calls.length = 0;
  envState.APP_ENV = "development";
  vi.mocked(startMaintenance).mockImplementation(async () => { calls.push("maintenance:on"); });
  vi.mocked(stopMaintenance).mockImplementation(async () => { calls.push("maintenance:off"); });
  vi.mocked(invalidateAllSessions).mockImplementation(async () => { calls.push("sessions"); });
  vi.mocked(disableOutboundEmail).mockImplementation(async () => { calls.push("email:off"); });
  vi.mocked(enableOutboundEmail).mockImplementation(async () => { calls.push("email:on"); });
  pg.restoreDumpInto.mockImplementation(async (_dump: string, name: string) => { calls.push(`pg_restore:${name}`); });
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("restoreFromBackupFile", () => {
  it("restores in the documented order", async () => {
    const result = await run(await makeBackup());
    expect(result.summary.createdAt).toBe("2026-11-20T10:00:00.000Z");
    expect(calls).toEqual([
      "pre-restore-backup",
      "upload:pre-restore/latest.mxbk",
      "maintenance:on",
      "drop:ehs_restore",
      "create:ehs_restore<ehs",
      "pg_restore:ehs_restore",
      "migrate:/ehs_restore",
      "disconnect",
      "swap:ehs_restore->ehs->ehs_prev",
      "email:off",
      "put:keep/a.jpg",
      "delete:extra/new.jpg",
      "reset-queues",
      "audit:BACKUP_RESTORED",
      "sessions",
      "maintenance:off",
    ]);
  });

  it("re-enables email when restoring in production", async () => {
    envState.APP_ENV = "production";
    await run(await makeBackup());
    expect(calls).toContain("email:on");
    expect(calls).not.toContain("email:off");
  });

  it("stops before touching anything when the password is wrong", async () => {
    await expect(run(await makeBackup(), "wrong-password-xx")).rejects.toMatchObject({ code: "BACKUP_DECRYPT_FAILED" });
    expect(calls).toEqual([]);
  });

  it("refuses a backup from a newer version", async () => {
    await expect(run(await makeBackup(["20260101000000_init", "20270101000000_future"]))).rejects.toMatchObject({ code: "BACKUP_NEWER_THAN_APP" });
    expect(calls).toEqual([]);
  });

  it("drops the half-restored database and leaves maintenance when pg_restore fails", async () => {
    pg.restoreDumpInto.mockRejectedValueOnce(new Error("pg_restore boom"));
    await expect(run(await makeBackup())).rejects.toThrow("pg_restore boom");
    expect(calls).not.toContain("swap:ehs_restore->ehs->ehs_prev");
    expect(calls.slice(-2)).toEqual(["drop:ehs_restore", "maintenance:off"]);
  });

  it("still invalidates sessions and leaves maintenance when attachments fail after the swap", async () => {
    storage.putAttachmentObject.mockRejectedValueOnce(new Error("s3 boom"));
    await expect(run(await makeBackup())).rejects.toThrow("s3 boom");
    expect(calls.slice(-3)).toEqual(["email:off", "sessions", "maintenance:off"]);
  });

  it("keeps the original error when invalidating sessions also fails after the swap", async () => {
    storage.putAttachmentObject.mockRejectedValueOnce(new Error("s3 boom"));
    vi.mocked(invalidateAllSessions).mockImplementationOnce(async () => { calls.push("sessions"); throw new Error("invalidate boom"); });
    await expect(run(await makeBackup())).rejects.toThrow("s3 boom");
    expect(calls.slice(-2)).toEqual(["sessions", "maintenance:off"]);
  });

  it("logs (without failing differently) when dropping the half-restored database also fails", async () => {
    pg.restoreDumpInto.mockRejectedValueOnce(new Error("pg_restore boom"));
    pg.dropDatabaseIfExists
      .mockImplementationOnce(async (name: string) => { calls.push(`drop:${name}`); })
      .mockImplementationOnce(async () => { throw new Error("drop boom"); });
    await expect(run(await makeBackup())).rejects.toThrow("pg_restore boom");
    expect(vi.mocked(logger.warn)).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error), database: "ehs_restore", jobId: "9" }),
      "backup_restore_drop_failed",
    );
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain(PASSWORD);
    expect(calls.at(-1)).toBe("maintenance:off");
  });
});
