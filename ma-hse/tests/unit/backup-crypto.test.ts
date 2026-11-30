import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptBackupPrefix, encryptStreamToFile, openDecryptStream } from "@/lib/backup/crypto";
import { BackupError } from "@/lib/backup/errors";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "mxbk-test-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); });

async function readAll(stream: Readable) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

const PASSWORD = "correct horse battery";
const plain = Buffer.from("x".repeat(100_000) + "fim");

describe("backup crypto", () => {
  it("round-trips a stream and verifies the tag", async () => {
    const file = path.join(dir, "a.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const encrypted = await readFile(file);
    expect(encrypted.subarray(0, 4).toString("ascii")).toBe("MXBK");
    expect(encrypted.includes(Buffer.from("fim"))).toBe(false);
    const { stream, verified } = await openDecryptStream(file, PASSWORD);
    expect((await readAll(stream)).equals(plain)).toBe(true);
    await expect(verified).resolves.toBeUndefined();
  });

  it("rejects a wrong password", async () => {
    const file = path.join(dir, "b.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const { stream, verified } = await openDecryptStream(file, "wrong password!!");
    await readAll(stream).catch(() => undefined);
    await expect(verified).rejects.toMatchObject({ code: "BACKUP_DECRYPT_FAILED" });
  });

  it("rejects a file with one altered byte", async () => {
    const file = path.join(dir, "c.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const bytes = await readFile(file);
    bytes[100] ^= 0xff;
    await writeFile(file, bytes);
    const { stream, verified } = await openDecryptStream(file, PASSWORD);
    await readAll(stream).catch(() => undefined);
    await expect(verified).rejects.toBeInstanceOf(BackupError);
  });

  it("refuses files without the MXBK header", async () => {
    const file = path.join(dir, "d.mxbk");
    await writeFile(file, Buffer.alloc(200, 1));
    await expect(openDecryptStream(file, PASSWORD)).rejects.toMatchObject({ code: "BACKUP_INVALID_FORMAT" });
  });

  it("decrypts a prefix without the tag", async () => {
    const file = path.join(dir, "e.mxbk");
    await encryptStreamToFile(Readable.from([plain]), file, PASSWORD);
    const prefix = (await readFile(file)).subarray(0, 33 + 10);
    expect((await decryptBackupPrefix(prefix, PASSWORD)).toString()).toBe("xxxxxxxxxx");
  });

  it("rejects verified (never hangs) when the stream is destroyed midway", async () => {
    const file = path.join(dir, "f.mxbk");
    await encryptStreamToFile(Readable.from([randomBytes(2 * 1024 * 1024)]), file, PASSWORD);
    const { stream, verified } = await openDecryptStream(file, PASSWORD);
    verified.catch(() => undefined);
    await new Promise<void>((resolve) => stream.once("data", () => resolve()));
    stream.destroy();
    await expect(verified).rejects.toMatchObject({ code: "BACKUP_DECRYPT_FAILED" });
  });

  it("passes through a consumer error and closes the file when destroyed with an error", async () => {
    const file = path.join(dir, "g.mxbk");
    await encryptStreamToFile(Readable.from([randomBytes(2 * 1024 * 1024)]), file, PASSWORD);
    const { stream, verified } = await openDecryptStream(file, PASSWORD);
    verified.catch(() => undefined);
    stream.on("error", () => undefined);
    await new Promise<void>((resolve) => stream.once("data", () => resolve()));
    stream.destroy(new Error("boom"));
    await expect(verified).rejects.toThrow("boom");
    await new Promise((resolve) => setTimeout(resolve, 200));
    await rm(file); // fails on Windows if the read stream is still open
  });
});
