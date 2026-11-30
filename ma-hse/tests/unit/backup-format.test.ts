import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertBackupCompatible,
  backupFileName,
  backupSummarySchema,
  findUnknownMigrations,
  listAppMigrations,
} from "@/lib/backup/format";
import { backupErrorStatus } from "@/lib/backup/errors";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  dir = null;
});

describe("backup format", () => {
  it("accepts a backup with the same or older migrations", () => {
    expect(findUnknownMigrations(["a", "b"], ["a", "b", "c"])).toEqual([]);
    expect(() => assertBackupCompatible(["a"], ["a", "b"])).not.toThrow();
  });

  it("refuses a backup with migrations the app does not know", () => {
    expect(findUnknownMigrations(["a", "z"], ["a"])).toEqual(["z"]);
    expect(() => assertBackupCompatible(["a", "z"], ["a"])).toThrow(expect.objectContaining({ code: "BACKUP_NEWER_THAN_APP" }));
    expect(backupErrorStatus("BACKUP_NEWER_THAN_APP")).toBe(409);
  });

  it("lists migration folders that contain migration.sql, sorted", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "mig-"));
    await mkdir(path.join(dir, "20260102_b"));
    await writeFile(path.join(dir, "20260102_b", "migration.sql"), "");
    await mkdir(path.join(dir, "20260101_a"));
    await writeFile(path.join(dir, "20260101_a", "migration.sql"), "");
    await mkdir(path.join(dir, "empty"));
    await writeFile(path.join(dir, "migration_lock.toml"), "");
    expect(await listAppMigrations(dir)).toEqual(["20260101_a", "20260102_b"]);
  });

  it("builds the download file name in UTC", () => {
    expect(backupFileName("production", new Date("2026-11-24T10:05:30.000Z"))).toBe("maxsafety-backup-production-20261124-1005.mxbk");
    expect(backupFileName("development", new Date("2026-11-24T10:05:30.000Z"), "maxsafety-pre-restore")).toBe("maxsafety-pre-restore-development-20261124-1005.mxbk");
  });

  it("validates the summary shape", () => {
    expect(backupSummarySchema.safeParse({ formatVersion: 2 }).success).toBe(false);
  });
});
