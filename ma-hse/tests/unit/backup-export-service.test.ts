import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/backup/pg-tools", () => ({
  dumpDatabase: vi.fn(async (outPath: string) => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(outPath, "PGDMP-fake");
  }),
}));
vi.mock("@/lib/backup/backup-storage", () => ({
  listAttachmentObjects: vi.fn(async () => [{ key: "plants/a.jpg", size: 3 }]),
  openAttachmentObject: vi.fn(async () => ({ body: Readable.from([Buffer.from("abc")]), contentType: "image/jpeg" })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => [{ migration_name: "20260101000000_init" }]),
    plant: { count: vi.fn(async () => 2) },
    user: { count: vi.fn(async () => 5) },
    communication: { count: vi.fn(async () => 7) },
    action: { count: vi.fn(async () => 3) },
    sEWO: { count: vi.fn(async () => 1) },
  },
}));

import { extractBackupArchive } from "@/lib/backup/archive";
import { openDecryptStream } from "@/lib/backup/crypto";
import { createBackupFile } from "@/lib/backup/export-service";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-export-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("createBackupFile", () => {
  it("dumps, packs and encrypts database and attachments", async () => {
    const phases: string[] = [];
    const result = await createBackupFile({
      password: "a-very-long-password", actorEmail: "n0@example.com", workDir: path.join(dir, "work"),
      onProgress: (progress) => phases.push(progress.phase),
    });
    expect(result.summary).toMatchObject({
      formatVersion: 1, createdByEmail: "n0@example.com", migrations: ["20260101000000_init"],
      counts: { plants: 2, users: 5, communications: 7, actions: 3, sewos: 1, attachments: 1 }, objectCount: 1, objectBytes: 3,
    });
    expect(result.size).toBeGreaterThan(33);
    expect(phases).toEqual(expect.arrayContaining(["database", "attachments", "encrypting"]));

    const { stream, verified } = await openDecryptStream(result.filePath, "a-very-long-password");
    const extracted = await extractBackupArchive({ stream, targetDir: path.join(dir, "check") });
    await verified;
    expect(await readFile(extracted.databaseDumpPath, "utf8")).toBe("PGDMP-fake");
    expect(extracted.objects).toEqual([expect.objectContaining({ key: "plants/a.jpg", contentType: "image/jpeg" })]);
    expect(await readFile(extracted.objectPath(0), "utf8")).toBe("abc");
  });
});
