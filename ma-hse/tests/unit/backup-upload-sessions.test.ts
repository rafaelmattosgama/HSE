import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/backup/redis", () => ({
  getReadyBackupRedis: async () => ({
    set: vi.fn(async (key: string, value: string) => { store.set(key, value); return "OK"; }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    del: vi.fn(async (key: string) => { store.delete(key); return 1; }),
  }),
}));
vi.mock("@/lib/backup/backup-storage", () => ({
  BACKUP_KEYS: { upload: (id: string) => `uploads/${id}.mxbk` },
  startBackupUpload: vi.fn(async () => "s3-upload-1"),
}));

import { createUploadSession, getUploadSession, markUploadCompleted } from "@/lib/backup/upload-sessions";

beforeEach(() => store.clear());

describe("backup upload sessions", () => {
  it("creates a session only its owner can read", async () => {
    const session = await createUploadSession("user-1");
    expect(session).toMatchObject({ userId: "user-1", s3UploadId: "s3-upload-1", completed: false });
    await expect(getUploadSession(session.uploadId, "user-1")).resolves.toMatchObject({ uploadId: session.uploadId });
    await expect(getUploadSession(session.uploadId, "user-2")).rejects.toMatchObject({ code: "BACKUP_NOT_FOUND" });
  });

  it("marks a session as completed", async () => {
    const session = await createUploadSession("user-1");
    await markUploadCompleted(session);
    await expect(getUploadSession(session.uploadId, "user-1")).resolves.toMatchObject({ completed: true });
  });
});
