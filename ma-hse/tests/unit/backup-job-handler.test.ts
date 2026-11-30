import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  BACKUP_KEYS: { export: (id: string) => `exports/${id}.mxbk`, upload: (id: string) => `uploads/${id}.mxbk` },
  ensureBackupBucket: vi.fn(async () => undefined),
  deleteExpiredBackupObjects: vi.fn(async () => 0),
  uploadFileToBackupBucket: vi.fn(async () => undefined),
  downloadBackupObjectToFile: vi.fn<(key: string, filePath: string) => Promise<void>>(async () => undefined),
  deleteBackupObject: vi.fn(async () => undefined),
}));
vi.mock("@/lib/backup/backup-storage", () => storage);
vi.mock("@/lib/backup/export-service", () => ({
  createBackupFile: vi.fn<(input: { workDir: string }) => Promise<unknown>>(async () => ({
    filePath: "/tmp/x/backup.mxbk", size: 1234,
    summary: { sourceEnvironment: "production", createdAt: "2026-11-20T10:00:00.000Z", counts: { plants: 1 } },
  })),
}));
vi.mock("@/lib/backup/restore-service", () => ({
  restoreFromBackupFile: vi.fn<(input: Record<string, unknown>) => Promise<unknown>>(async () => ({ summary: { createdAt: "2026-11-20T10:00:00.000Z", sourceEnvironment: "production" }, preRestoreSize: 99 })),
}));
vi.mock("@/lib/backup/upload-sessions", () => ({ deleteUploadSession: vi.fn(async () => undefined) }));
vi.mock("@/lib/backup/maintenance", () => ({ refreshMaintenance: vi.fn(async () => undefined) }));
vi.mock("@/jobs/reset-queues", () => ({ resetQueuesAfterRestore: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ writeAuditLog: vi.fn(async () => undefined), buildDiff: vi.fn(() => ({ fieldsChanged: [] })) }));

import { handleSystemBackup } from "@/jobs/handlers/system-backup";
import { resetQueuesAfterRestore } from "@/jobs/reset-queues";
import { writeAuditLog } from "@/lib/audit";
import { createBackupFile } from "@/lib/backup/export-service";
import { BackupError } from "@/lib/backup/errors";
import { sealBackupSecret } from "@/lib/backup/job-secret";
import { refreshMaintenance } from "@/lib/backup/maintenance";
import { restoreFromBackupFile } from "@/lib/backup/restore-service";

function fakeJob(data: Record<string, unknown>) {
  return { id: "42", data, updateData: vi.fn(async () => undefined), updateProgress: vi.fn(async () => undefined) };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("handleSystemBackup", () => {
  it("creates, uploads and audits an export, clearing the sealed password first", async () => {
    const job = fakeJob({ kind: "export", actorUserId: "u1", actorEmail: "n0@example.com", sealedPassword: sealBackupSecret("export-password-1") });
    const result = await handleSystemBackup(job as never);
    expect(job.updateData).toHaveBeenCalledWith(expect.objectContaining({ sealedPassword: null }));
    expect(vi.mocked(createBackupFile).mock.calls[0][0]).toMatchObject({ password: "export-password-1", actorEmail: "n0@example.com" });
    expect(storage.uploadFileToBackupBucket).toHaveBeenCalledWith("exports/42.mxbk", "/tmp/x/backup.mxbk");
    expect(vi.mocked(writeAuditLog).mock.calls[0][0]).toMatchObject({ action: "BACKUP_CREATED", entityId: "42" });
    expect(JSON.stringify(vi.mocked(writeAuditLog).mock.calls[0][0])).not.toContain("export-password-1");
    expect(result).toEqual({ kind: "export", fileName: "maxsafety-backup-production-20261120-1000.mxbk", size: 1234 });
  });

  it("downloads the upload, restores it and deletes the uploaded file", async () => {
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    const result = await handleSystemBackup(job as never);
    expect(storage.downloadBackupObjectToFile).toHaveBeenCalledWith("uploads/up-1.mxbk", expect.stringContaining("upload.mxbk"));
    expect(vi.mocked(restoreFromBackupFile).mock.calls[0][0]).toMatchObject({ password: "restore-password-1", jobId: "42", resetQueues: resetQueuesAfterRestore });
    expect(storage.deleteBackupObject).toHaveBeenCalledWith("uploads/up-1.mxbk");
    expect(result).toEqual({ kind: "restore", backupCreatedAt: "2026-11-20T10:00:00.000Z", sourceEnvironment: "production", preRestoreSize: 99 });
  });

  it("fails when the password was already consumed", async () => {
    await expect(handleSystemBackup(fakeJob({ kind: "export", actorUserId: "u1", actorEmail: null, sealedPassword: null }) as never))
      .rejects.toThrow(/palavra-passe/i);
  });

  it("prefixes backup errors with their code", async () => {
    vi.mocked(restoreFromBackupFile).mockRejectedValueOnce(new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada."));
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    await expect(handleSystemBackup(job as never)).rejects.toThrow("BACKUP_DECRYPT_FAILED: Palavra-passe errada.");
  });

  it("fails with a coded error and still clears the seal when the sealed password is corrupt", async () => {
    const job = fakeJob({ kind: "export", actorUserId: "u1", actorEmail: null, sealedPassword: "not-a-valid-seal" });
    await expect(handleSystemBackup(job as never)).rejects.toThrow(/^BACKUP_PASSWORD_UNAVAILABLE: /);
    expect(job.updateData).toHaveBeenCalledWith(expect.objectContaining({ sealedPassword: null }));
  });

  it("uses the same code when the password was already consumed", async () => {
    await expect(handleSystemBackup(fakeJob({ kind: "export", actorUserId: "u1", actorEmail: null, sealedPassword: null }) as never))
      .rejects.toThrow(/^BACKUP_PASSWORD_UNAVAILABLE: /);
  });

  it("does not let a failing work dir cleanup or upload cleanup replace the outcome", async () => {
    storage.deleteBackupObject.mockRejectedValueOnce(new Error("s3 down"));
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    await expect(handleSystemBackup(job as never)).resolves.toMatchObject({ kind: "restore" });
  });

  it("removes its work dir when the export fails", async () => {
    let workDir = "";
    vi.mocked(createBackupFile).mockImplementationOnce(async (input: { workDir: string }) => {
      workDir = input.workDir;
      await mkdir(workDir, { recursive: true });
      await writeFile(path.join(workDir, "database.dump"), "partial");
      throw new Error("pg_dump failed");
    });
    const job = fakeJob({ kind: "export", actorUserId: "u1", actorEmail: null, sealedPassword: sealBackupSecret("export-password-1") });
    await expect(handleSystemBackup(job as never)).rejects.toThrow("pg_dump failed");
    expect(workDir).not.toBe("");
    expect(existsSync(workDir)).toBe(false);
  });

  it("removes its work dir when the restore fails", async () => {
    let encrypted = "";
    storage.downloadBackupObjectToFile.mockImplementationOnce(async (_key: string, filePath: string) => {
      encrypted = filePath;
      await writeFile(filePath, "x");
    });
    vi.mocked(restoreFromBackupFile).mockRejectedValueOnce(new Error("boom"));
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    await expect(handleSystemBackup(job as never)).rejects.toThrow("boom");
    expect(encrypted).not.toBe("");
    expect(existsSync(path.dirname(encrypted))).toBe(false);
  });

  it("refreshes maintenance every 60 s during a restore and stops afterwards", async () => {
    let finish: () => void = () => undefined;
    vi.mocked(restoreFromBackupFile).mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ summary: { createdAt: "2026-11-20T10:00:00.000Z", sourceEnvironment: "production" }, preRestoreSize: 1 } as never);
    }));
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const pending = handleSystemBackup(job as never);
    // let the real async setup (mkdtemp, storage mocks) reach restoreFromBackupFile
    await vi.waitFor(() => expect(restoreFromBackupFile).toHaveBeenCalled());
    vi.advanceTimersByTime(125_000);
    expect(vi.mocked(refreshMaintenance).mock.calls.length).toBe(2);
    finish();
    await pending;
    vi.advanceTimersByTime(180_000);
    expect(vi.mocked(refreshMaintenance).mock.calls.length).toBe(2);
  });

  it("stops refreshing maintenance 3 h after the restore started, so a hung restore cannot block the platform forever", async () => {
    let finish: () => void = () => undefined;
    let onProgress: (progress: { phase: string }) => void = () => undefined;
    vi.mocked(restoreFromBackupFile).mockImplementationOnce((input) => new Promise((resolve) => {
      onProgress = input.onProgress as typeof onProgress;
      finish = () => resolve({ summary: { createdAt: "2026-11-20T10:00:00.000Z", sourceEnvironment: "production" }, preRestoreSize: 1 } as never);
    }));
    const job = fakeJob({ kind: "restore", actorUserId: "u1", actorEmail: null, uploadId: "up-1", sealedPassword: sealBackupSecret("restore-password-1") });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const pending = handleSystemBackup(job as never);
    await vi.waitFor(() => expect(restoreFromBackupFile).toHaveBeenCalled());
    vi.advanceTimersByTime(2 * 3_600_000);
    const beforeCutoff = vi.mocked(refreshMaintenance).mock.calls.length;
    expect(beforeCutoff).toBeGreaterThanOrEqual(119);
    vi.advanceTimersByTime(3_600_000 + 120_000);
    const atCutoff = vi.mocked(refreshMaintenance).mock.calls.length;
    expect(atCutoff).toBeGreaterThan(beforeCutoff);
    vi.advanceTimersByTime(3_600_000);
    onProgress({ phase: "restoring-attachments" });
    expect(vi.mocked(refreshMaintenance).mock.calls.length).toBe(atCutoff);
    finish();
    await pending;
  });
});
