import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import tar from "tar-stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptStreamToFile, openDecryptStream } from "@/lib/backup/crypto";
import { extractBackupArchive, readBackupSummary, writeBackupArchive } from "@/lib/backup/archive";
import type { BackupSummary } from "@/lib/backup/format";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-arch-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); });

const summary: BackupSummary = {
  formatVersion: 1, appVersion: "v3.0.0", sourceEnvironment: "production", createdAt: "2026-11-24T10:00:00.000Z",
  createdByEmail: "admin@example.com", migrations: ["20260101_a"], counts: { plants: 2 }, objectCount: 2, objectBytes: 6,
};

function source(objects: Record<string, string>) {
  return async (key: string) => ({ body: Readable.from([Buffer.from(objects[key])]), contentType: "image/jpeg" });
}

function tamperedArchive(dump: string) {
  const pack = tar.pack();
  pack.entry({ name: "summary.json" }, JSON.stringify(summary));
  pack.entry({ name: "database.dump" }, dump);
  pack.entry({ name: "objects/0" }, "abc");
  pack.entry({ name: "objects.json" }, JSON.stringify([{ index: 0, key: "a.jpg", size: 3, sha256: createHash("sha256").update("xyz").digest("hex"), contentType: null }]));
  pack.finalize();
  return pack as unknown as Readable;
}

describe("backup archive", () => {
  it("writes and extracts summary, dump and objects with checksums", async () => {
    const dump = path.join(dir, "in.dump");
    await writeFile(dump, "PGDMP-data");
    const progress: number[] = [];
    const stream = writeBackupArchive({
      summary, databaseDumpPath: dump,
      objects: [{ key: "plants/a.jpg", size: 3 }, { key: "plants/b.pdf", size: 3 }],
      openObject: source({ "plants/a.jpg": "abc", "plants/b.pdf": "def" }),
      onObject: (done) => progress.push(done),
    });
    const extracted = await extractBackupArchive({ stream, targetDir: path.join(dir, "out") });
    expect(extracted.summary).toEqual(summary);
    expect(await readFile(extracted.databaseDumpPath, "utf8")).toBe("PGDMP-data");
    expect(extracted.objects.map((o) => o.key)).toEqual(["plants/a.jpg", "plants/b.pdf"]);
    expect(await readFile(extracted.objectPath(1), "utf8")).toBe("def");
    expect(extracted.objects[0].sha256).toBe(createHash("sha256").update("abc").digest("hex"));
    expect(progress).toEqual([1, 2]);
  });

  it("detects an object whose checksum does not match the index", async () => {
    await expect(extractBackupArchive({ stream: tamperedArchive("PGDMP"), targetDir: path.join(dir, "out") }))
      .rejects.toMatchObject({ code: "BACKUP_CORRUPTED" });
  });

  it("rejects unexpected entries", async () => {
    const pack = tar.pack();
    pack.entry({ name: "../../evil" }, "x");
    pack.finalize();
    await expect(extractBackupArchive({ stream: pack as unknown as Readable, targetDir: path.join(dir, "out") }))
      .rejects.toMatchObject({ code: "BACKUP_INVALID_FORMAT" });
  });

  it("reads only the summary from the start of the archive", async () => {
    const dump = path.join(dir, "in.dump");
    await writeFile(dump, "PGDMP-data");
    const stream = writeBackupArchive({ summary, databaseDumpPath: dump, objects: [], openObject: source({}) });
    await expect(readBackupSummary(stream)).resolves.toEqual(summary);
  });

  it("reads the summary from a truncated prefix cut in the middle of a large dump", async () => {
    const dump = path.join(dir, "big.dump");
    await writeFile(dump, Buffer.alloc(2 * 1024 * 1024, 7));
    const full = writeBackupArchive({ summary, databaseDumpPath: dump, objects: [], openObject: source({}) });
    const chunks: Buffer[] = [];
    for await (const chunk of full) chunks.push(Buffer.from(chunk));
    const prefix = Buffer.concat(chunks).subarray(0, 1024 * 1024);
    await expect(readBackupSummary(Readable.from([prefix]))).resolves.toEqual(summary);
  });

  it("destroys the object source when the consumer destroys the archive mid-object", async () => {
    const dump = path.join(dir, "in.dump");
    await writeFile(dump, "PGDMP-data");
    let body!: Readable;
    const stream = writeBackupArchive({
      summary, databaseDumpPath: dump, objects: [{ key: "a", size: 100 }],
      openObject: async () => {
        body = new Readable({ read() { /* never ends */ } });
        body.push(Buffer.from("abc"));
        return { body, contentType: null };
      },
    });
    stream.resume();
    await vi.waitFor(() => expect(body).toBeDefined());
    stream.destroy();
    await vi.waitFor(() => expect(body.destroyed).toBe(true));
  });

  it("wraps tar errors from a too-short prefix as BACKUP_INVALID_FORMAT", async () => {
    await expect(readBackupSummary(Readable.from([Buffer.alloc(0)]))).rejects.toMatchObject({ code: "BACKUP_INVALID_FORMAT" });
    await expect(readBackupSummary(Readable.from([Buffer.from("abc")]))).rejects.toMatchObject({ code: "BACKUP_INVALID_FORMAT" });
  });

  it("destroys the input stream when extraction fails", async () => {
    const pack = tar.pack();
    pack.entry({ name: "../../evil" }, "x");
    pack.finalize();
    const input = pack as unknown as Readable;
    await expect(extractBackupArchive({ stream: input, targetDir: path.join(dir, "out") })).rejects.toBeDefined();
    expect(input.destroyed).toBe(true);
  });

  it("rejects promptly when the decrypt stream fails (wrong password) instead of hanging", async () => {
    const file = path.join(dir, "small.mxbk");
    await encryptStreamToFile(Readable.from([Buffer.alloc(2048, 1)]), file, "right-password-1");
    const { stream } = await openDecryptStream(file, "wrong-password-xx");
    await expect(extractBackupArchive({ stream, targetDir: path.join(dir, "out") })).rejects.toBeDefined();
  }, 3000);
});
