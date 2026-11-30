import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const n0 = { session: { user: { id: "n0-user", email: "n0@example.com" } } };
const authMock = vi.hoisted(() => ({ requireN0: vi.fn() }));
vi.mock("@/lib/auth/require-n0", () => authMock);

const jobsMock = vi.hoisted(() => ({
  enqueueBackupJob: vi.fn(async () => "21"),
  getBackupJob: vi.fn(async () => null),
  describeBackupJob: vi.fn(),
}));
vi.mock("@/lib/backup/backup-jobs", () => jobsMock);

const sessionsMock = vi.hoisted(() => ({
  createUploadSession: vi.fn(async () => ({ uploadId: "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11", userId: "n0-user", s3UploadId: "s3", completed: false, createdAt: "" })),
  getUploadSession: vi.fn(async () => ({ uploadId: "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11", userId: "n0-user", s3UploadId: "s3", completed: true, createdAt: "" })),
  markUploadCompleted: vi.fn(async () => undefined),
}));
vi.mock("@/lib/backup/upload-sessions", () => sessionsMock);

const storageMock = vi.hoisted(() => ({
  BACKUP_KEYS: { export: (id: string) => `exports/${id}.mxbk`, upload: (id: string) => `uploads/${id}.mxbk`, preRestore: "pre-restore/latest.mxbk" },
  getBackupObjectStream: vi.fn(async () => ({ body: Readable.from([Buffer.from("data")]), size: 4 })),
  uploadBackupPart: vi.fn(async () => undefined),
  completeBackupUpload: vi.fn(async () => undefined),
  headBackupObject: vi.fn(async () => ({ size: 4, lastModified: new Date("2026-11-20T10:00:00.000Z") })),
  readBackupObjectPrefix: vi.fn(async () => Buffer.alloc(64)),
}));
vi.mock("@/lib/backup/backup-storage", () => storageMock);

const cryptoMock = vi.hoisted(() => ({ decryptBackupPrefix: vi.fn(async () => Buffer.from("tar")) }));
vi.mock("@/lib/backup/crypto", () => cryptoMock);
const archiveMock = vi.hoisted(() => ({ readBackupSummary: vi.fn() }));
vi.mock("@/lib/backup/archive", () => archiveMock);
vi.mock("@/lib/backup/format", async () => {
  const actual = await vi.importActual<typeof import("@/lib/backup/format")>("@/lib/backup/format");
  return { ...actual, listAppMigrations: vi.fn(async () => ["m1"]) };
});
const rateMock = vi.hoisted(() => ({ consumeRateLimit: vi.fn(async () => ({ allowed: true, remaining: 4, resetAt: 0 })) }));
vi.mock("@/lib/rate-limit", () => rateMock);
const bcryptMock = vi.hoisted(() => ({ compare: vi.fn(async () => true) }));
vi.mock("bcryptjs", () => bcryptMock);
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: vi.fn(async () => ({ passwordHash: "hash" })) } } }));
const auditMock = vi.hoisted(() => ({ writeAuditLog: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audit")>("@/lib/audit");
  return { ...actual, writeAuditLog: auditMock.writeAuditLog };
});

import { POST as postExport } from "@/app/api/admin/backup/exports/route";
import { GET as downloadExport } from "@/app/api/admin/backup/exports/[id]/download/route";
import { POST as inspect } from "@/app/api/admin/backup/uploads/[id]/inspect/route";
import { PUT as putPart } from "@/app/api/admin/backup/uploads/[id]/parts/[part]/route";
import { POST as startUpload } from "@/app/api/admin/backup/uploads/route";
import { POST as postRestore } from "@/app/api/admin/backup/restores/route";
import { BackupError } from "@/lib/backup/errors";

const UPLOAD_ID = "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11";
const json = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const restoreBody = { uploadId: UPLOAD_ID, backupPassword: "backup-pass-123", loginPassword: "login-pass", confirmation: "REPOR" };

beforeEach(() => {
  vi.clearAllMocks();
  authMock.requireN0.mockResolvedValue(n0);
  rateMock.consumeRateLimit.mockResolvedValue({ allowed: true, remaining: 4, resetAt: 0 });
  bcryptMock.compare.mockResolvedValue(true);
});

describe("backup routes", () => {
  it("only lets N0 in", async () => {
    authMock.requireN0.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await postExport(json({ password: "123456789012", passwordConfirmation: "123456789012" }))).status).toBe(403);
    expect(jobsMock.enqueueBackupJob).not.toHaveBeenCalled();
  });

  it("starts an export and never echoes the password", async () => {
    const response = await postExport(json({ password: "123456789012", passwordConfirmation: "123456789012" }));
    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body).toEqual({ ok: true, data: { jobId: "21" } });
    expect(jobsMock.enqueueBackupJob).toHaveBeenCalledWith({ kind: "export", actorUserId: "n0-user", actorEmail: "n0@example.com", password: "123456789012" });
  });

  it("rejects short or mismatched passwords", async () => {
    expect((await postExport(json({ password: "short", passwordConfirmation: "short" }))).status).toBe(422);
    expect((await postExport(json({ password: "123456789012", passwordConfirmation: "123456789013" }))).status).toBe(422);
  });

  it("maps BACKUP_BUSY to 409", async () => {
    jobsMock.enqueueBackupJob.mockRejectedValueOnce(new BackupError("BACKUP_BUSY", "ocupado"));
    const response = await postExport(json({ password: "123456789012", passwordConfirmation: "123456789012" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ errorCode: "BACKUP_BUSY" });
  });

  it("streams a download as an attachment", async () => {
    const response = await downloadExport(new Request("http://localhost/x"), { params: Promise.resolve({ id: "21" }) });
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="maxsafety-backup-21.mxbk"');
    expect(await response.text()).toBe("data");
  });

  it("refuses parts above 8 MiB", async () => {
    sessionsMock.getUploadSession.mockResolvedValueOnce({ uploadId: UPLOAD_ID, userId: "n0-user", s3UploadId: "s3", completed: false, createdAt: "" });
    const request = new Request("http://localhost/x", { method: "PUT", body: new Uint8Array(9 * 1024 * 1024) });
    const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part: "1" }) });
    expect(response.status).toBe(413);
    expect(storageMock.uploadBackupPart).not.toHaveBeenCalled();
  });

  it("rejects invalid part numbers with 400", async () => {
    for (const part of ["0", "10001", "1.5", "abc"]) {
      const request = new Request("http://localhost/x", { method: "PUT", body: new Uint8Array(10) });
      const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part }) });
      expect(response.status).toBe(400);
    }
    expect(storageMock.uploadBackupPart).not.toHaveBeenCalled();
  });

  it("cancels a chunked body without content-length once it exceeds the limit", async () => {
    sessionsMock.getUploadSession.mockResolvedValueOnce({ uploadId: UPLOAD_ID, userId: "n0-user", s3UploadId: "s3", completed: false, createdAt: "" });
    let pulls = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request("http://localhost/x", { method: "PUT", body: stream, duplex: "half" } as RequestInit);
    const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part: "1" }) });
    expect(response.status).toBe(413);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(20);
    expect(storageMock.uploadBackupPart).not.toHaveBeenCalled();
  });

  it("accepts a numeric content-length matching the body", async () => {
    sessionsMock.getUploadSession.mockResolvedValueOnce({ uploadId: UPLOAD_ID, userId: "n0-user", s3UploadId: "s3", completed: false, createdAt: "" });
    const request = new Request("http://localhost/x", { method: "PUT", body: new Uint8Array(10), headers: { "content-length": "10" } });
    const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part: "1" }) });
    expect(response.status).toBe(200);
    const buffer = storageMock.uploadBackupPart.mock.calls[0]?.[3] as unknown as Buffer;
    expect(buffer.length).toBe(10);
  });

  it("rejects a declared content-length above 8 MiB with 413", async () => {
    const request = new Request("http://localhost/x", { method: "PUT", body: new Uint8Array(10), headers: { "content-length": String(8 * 1024 * 1024 + 1) } });
    const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part: "1" }) });
    expect(response.status).toBe(413);
  });

  it("rejects a non-numeric content-length with 400", async () => {
    const request = new Request("http://localhost/x", { method: "PUT", body: new Uint8Array(10), headers: { "content-length": "abc" } });
    const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part: "1" }) });
    expect(response.status).toBe(400);
  });

  it("destroys the stream when the download audit fails", async () => {
    const body = Readable.from([Buffer.from("data")]);
    storageMock.getBackupObjectStream.mockResolvedValueOnce({ body, size: 4 });
    auditMock.writeAuditLog.mockRejectedValueOnce(new Error("db down"));
    await expect(downloadExport(new Request("http://localhost/x"), { params: Promise.resolve({ id: "21" }) })).rejects.toThrow("db down");
    expect(body.destroyed).toBe(true);
  });

  it("accepts a valid part and audits the upload start", async () => {
    sessionsMock.getUploadSession.mockResolvedValueOnce({ uploadId: UPLOAD_ID, userId: "n0-user", s3UploadId: "s3", completed: false, createdAt: "" });
    const request = new Request("http://localhost/x", { method: "PUT", body: new Uint8Array(10) });
    const response = await putPart(request, { params: Promise.resolve({ id: UPLOAD_ID, part: "10000" }) });
    expect(response.status).toBe(200);
    expect(storageMock.uploadBackupPart).toHaveBeenCalledWith(`uploads/${UPLOAD_ID}.mxbk`, "s3", 10000, expect.any(Buffer));
    const started = await startUpload();
    expect(started.status).toBe(201);
    expect(auditMock.writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "BACKUP_UPLOAD_STARTED", actorUserId: "n0-user" }));
  });

  it("audits a successful inspection without secrets", async () => {
    archiveMock.readBackupSummary.mockResolvedValueOnce({ migrations: ["m1"], sourceEnvironment: "production" });
    const response = await inspect(json({ password: "topsecret-pass" }), { params: Promise.resolve({ id: UPLOAD_ID }) });
    expect(response.status).toBe(200);
    expect(auditMock.writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "BACKUP_INSPECTED", entityId: UPLOAD_ID }));
    expect(JSON.stringify(auditMock.writeAuditLog.mock.calls)).not.toContain("topsecret-pass");
  });

  it("returns BACKUP_DECRYPT_FAILED when the summary cannot be read", async () => {
    archiveMock.readBackupSummary.mockRejectedValueOnce(new BackupError("BACKUP_INVALID_FORMAT", "O backup não começa pelo resumo."));
    const response = await inspect(json({ password: "wrong" }), { params: Promise.resolve({ id: UPLOAD_ID }) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ errorCode: "BACKUP_DECRYPT_FAILED" });
  });

  it("requires the REPOR confirmation and the login password", async () => {
    expect((await postRestore(json({ ...restoreBody, confirmation: "repor" }))).status).toBe(403);
    bcryptMock.compare.mockResolvedValueOnce(false);
    expect((await postRestore(json(restoreBody))).status).toBe(403);
    expect(jobsMock.enqueueBackupJob).not.toHaveBeenCalled();
    const response = await postRestore(json(restoreBody));
    expect(response.status).toBe(202);
    expect(jobsMock.enqueueBackupJob).toHaveBeenCalledWith({ kind: "restore", actorUserId: "n0-user", actorEmail: "n0@example.com", uploadId: UPLOAD_ID, password: "backup-pass-123" });
    expect(auditMock.writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "BACKUP_RESTORE_REQUESTED", entityId: UPLOAD_ID, actorUserId: "n0-user" }));
    expect(JSON.stringify(auditMock.writeAuditLog.mock.calls)).not.toMatch(/backup-pass-123|login-pass/);
  });

  it("rate-limits password attempts", async () => {
    rateMock.consumeRateLimit.mockResolvedValueOnce({ allowed: false, remaining: 0, resetAt: 0 });
    expect((await postRestore(json(restoreBody))).status).toBe(429);
  });

  it("returns the standard error envelope when starting an upload fails with a backup error", async () => {
    sessionsMock.createUploadSession.mockRejectedValueOnce(new BackupError("BACKUP_REDIS_UNAVAILABLE", "Redis indisponível."));
    const response = await startUpload();
    expect(response?.status).toBe(503);
    expect(await response?.json()).toEqual({ ok: false, errorCode: "BACKUP_REDIS_UNAVAILABLE", message: "Redis indisponível." });
    expect(auditMock.writeAuditLog).not.toHaveBeenCalled();
  });

  it("lets unexpected errors from starting an upload propagate, like the other backup routes", async () => {
    sessionsMock.createUploadSession.mockRejectedValueOnce(new Error("s3 down"));
    await expect(startUpload()).rejects.toThrow("s3 down");
  });
});
