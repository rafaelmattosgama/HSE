import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/storage-service", () => ({ StorageService: { client: { send: sendMock } } }));

import {
  completeBackupUpload,
  deleteExpiredBackupObjects,
  ensureBackupBucket,
  getBackupObjectStream,
  uploadFileToBackupBucket,
} from "@/lib/backup/backup-storage";

type Sent = { constructor: { name: string }; input: Record<string, unknown> };
const sent = () => sendMock.mock.calls.map(([command]) => command as Sent);
const notFound = (name = "NotFound") => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: 404 } });

let dir: string;
beforeEach(async () => {
  sendMock.mockReset();
  dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-s3-"));
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("backup storage", () => {
  it("creates the backup bucket when it does not exist", async () => {
    sendMock.mockRejectedValueOnce(notFound()).mockResolvedValueOnce({});
    await ensureBackupBucket();
    expect(sent().map((c) => c.constructor.name)).toEqual(["HeadBucketCommand", "CreateBucketCommand"]);
    expect(sent()[1].input.Bucket).toBe("ehs-backups");
  });

  it("deletes only temporary files older than 24 hours", async () => {
    const now = Date.parse("2026-11-24T12:00:00.000Z");
    sendMock.mockImplementation(async (command: Sent) => {
      if (command.constructor.name === "ListObjectsV2Command") {
        return command.input.Prefix === "exports/"
          ? { Contents: [
              { Key: "exports/old.mxbk", Size: 1, LastModified: new Date(now - 25 * 3600_000) },
              { Key: "exports/new.mxbk", Size: 1, LastModified: new Date(now - 3600_000) },
            ] }
          : { Contents: [] };
      }
      return {};
    });
    expect(await deleteExpiredBackupObjects(now)).toBe(1);
    const deletion = sent().find((c) => c.constructor.name === "DeleteObjectsCommand");
    expect(deletion?.input.Delete).toEqual({ Objects: [{ Key: "exports/old.mxbk" }], Quiet: true });
  });

  it("completes a browser upload with the parts sorted by number", async () => {
    sendMock.mockImplementation(async (command: Sent) =>
      command.constructor.name === "ListPartsCommand"
        ? { Parts: [{ PartNumber: 2, ETag: "b" }, { PartNumber: 1, ETag: "a" }], IsTruncated: false }
        : {});
    await completeBackupUpload("uploads/u1.mxbk", "s3-upload");
    const complete = sent().find((c) => c.constructor.name === "CompleteMultipartUploadCommand");
    expect(complete?.input.MultipartUpload).toEqual({ Parts: [{ PartNumber: 1, ETag: "a" }, { PartNumber: 2, ETag: "b" }] });
  });

  it("maps a missing object to BACKUP_NOT_FOUND", async () => {
    sendMock.mockRejectedValueOnce(notFound("NoSuchKey"));
    await expect(getBackupObjectStream("exports/x.mxbk")).rejects.toMatchObject({ code: "BACKUP_NOT_FOUND" });
  });

  it("uploads small files with a single PutObject", async () => {
    const file = path.join(dir, "a.mxbk");
    await writeFile(file, "12345");
    sendMock.mockResolvedValue({});
    await uploadFileToBackupBucket("exports/1.mxbk", file);
    const body = sent()[0].input.Body as { destroy?: () => void };
    body.destroy?.();
    expect(sent()[0].constructor.name).toBe("PutObjectCommand");
    expect(sent()[0].input).toMatchObject({ Bucket: "ehs-backups", Key: "exports/1.mxbk", ContentLength: 5 });
  });
  it("also aborts pending multipart uploads older than 24 hours", async () => {
    const now = Date.parse("2026-11-24T12:00:00.000Z");
    sendMock.mockImplementation(async (command: Sent) => {
      if (command.constructor.name === "ListObjectsV2Command") return { Contents: [] };
      if (command.constructor.name === "ListMultipartUploadsCommand") {
        return { Uploads: [
          { Key: "uploads/old.mxbk", UploadId: "u-old", Initiated: new Date(now - 25 * 3600_000) },
          { Key: "uploads/new.mxbk", UploadId: "u-new", Initiated: new Date(now - 3600_000) },
        ], IsTruncated: false };
      }
      return {};
    });
    await deleteExpiredBackupObjects(now);
    const list = sent().find((c) => c.constructor.name === "ListMultipartUploadsCommand");
    expect(list?.input.Prefix).toBe("uploads/");
    const aborts = sent().filter((c) => c.constructor.name === "AbortMultipartUploadCommand");
    expect(aborts.map((c) => c.input)).toEqual([{ Bucket: "ehs-backups", Key: "uploads/old.mxbk", UploadId: "u-old" }]);
  });
});
