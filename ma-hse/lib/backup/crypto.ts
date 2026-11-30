import { createCipheriv, createDecipheriv, randomBytes, scrypt, type ScryptOptions } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import { BackupError } from "@/lib/backup/errors";
import {
  BACKUP_FORMAT_VERSION,
  BACKUP_HEADER_BYTES,
  BACKUP_IV_BYTES,
  BACKUP_MAGIC,
  BACKUP_SALT_BYTES,
  BACKUP_TAG_BYTES,
} from "@/lib/backup/format";

const SCRYPT_OPTIONS: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function deriveBackupKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, SCRYPT_OPTIONS, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

export function encodeBackupHeader(salt: Buffer, iv: Buffer) {
  return Buffer.concat([BACKUP_MAGIC, Buffer.from([BACKUP_FORMAT_VERSION]), salt, iv]);
}

export function decodeBackupHeader(header: Buffer) {
  if (header.length < BACKUP_HEADER_BYTES || !header.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)) {
    throw new BackupError("BACKUP_INVALID_FORMAT", "O ficheiro não é um backup MAx Safety (.mxbk).");
  }
  const version = header[BACKUP_MAGIC.length];
  if (version !== BACKUP_FORMAT_VERSION) {
    throw new BackupError("BACKUP_INVALID_FORMAT", `Versão de formato de backup não suportada: ${version}.`);
  }
  const saltStart = BACKUP_MAGIC.length + 1;
  const ivStart = saltStart + BACKUP_SALT_BYTES;
  return {
    salt: header.subarray(saltStart, ivStart),
    iv: header.subarray(ivStart, ivStart + BACKUP_IV_BYTES),
  };
}

/** Writes header + AES-256-GCM ciphertext of `source` + auth tag to `destPath`. */
export async function encryptStreamToFile(source: Readable, destPath: string, password: string) {
  const salt = randomBytes(BACKUP_SALT_BYTES);
  const iv = randomBytes(BACKUP_IV_BYTES);
  const key = await deriveBackupKey(password, salt);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const output = createWriteStream(destPath);
  await new Promise<void>((resolve, reject) => {
    const abort = (error: Error) => {
      source.destroy();
      cipher.destroy();
      output.destroy();
      reject(error);
    };
    source.on("error", abort);
    cipher.on("error", abort);
    output.on("error", abort);
    output.on("close", () => resolve());
    output.write(encodeBackupHeader(salt, iv));
    cipher.on("end", () => output.end(cipher.getAuthTag()));
    cipher.pipe(output, { end: false });
    source.pipe(cipher);
  });
}

/**
 * Opens an encrypted backup for streaming decryption. The plaintext is NOT
 * authenticated until `verified` resolves (after the stream is read to the end):
 * callers must not use any data before awaiting `verified`.
 * `verified` always settles: destroying the stream midway rejects it.
 */
export async function openDecryptStream(filePath: string, password: string) {
  const { size } = await stat(filePath);
  if (size <= BACKUP_HEADER_BYTES + BACKUP_TAG_BYTES) {
    throw new BackupError("BACKUP_INVALID_FORMAT", "O ficheiro de backup está vazio ou incompleto.");
  }
  const header = Buffer.alloc(BACKUP_HEADER_BYTES);
  const tag = Buffer.alloc(BACKUP_TAG_BYTES);
  const handle = await open(filePath, "r");
  try {
    await handle.read(header, 0, BACKUP_HEADER_BYTES, 0);
    await handle.read(tag, 0, BACKUP_TAG_BYTES, size - BACKUP_TAG_BYTES);
  } finally {
    await handle.close();
  }
  const { salt, iv } = decodeBackupHeader(header);
  const key = await deriveBackupKey(password, salt);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const body = createReadStream(filePath, { start: BACKUP_HEADER_BYTES, end: size - BACKUP_TAG_BYTES - 1 });
  const verified = new Promise<void>((resolve, reject) => {
    let ended = false;
    let rejected = false;
    const fail = (error: Error) => {
      if (rejected) return;
      rejected = true;
      reject(error);
    };
    decipher.on("end", () => {
      ended = true;
      resolve();
    });
    decipher.on("error", (error) => {
      // Only the GCM tag mismatch means "wrong password / altered file"; errors injected by a consumer pass through.
      const isAuthFailure = /unable to authenticate data/i.test(error.message);
      fail(isAuthFailure ? new BackupError("BACKUP_DECRYPT_FAILED", "Palavra-passe errada ou ficheiro de backup alterado.") : error);
    });
    decipher.on("close", () => {
      if (ended) return;
      body.destroy();
      fail(new BackupError("BACKUP_DECRYPT_FAILED", "A leitura do backup foi interrompida antes de terminar."));
    });
    body.on("error", fail);
  });
  verified.catch(() => undefined);
  body.on("error", (error) => decipher.destroy(error));
  body.pipe(decipher);
  return { stream: decipher as Readable, verified };
}

/** Decrypts the start of a backup WITHOUT authenticating it, only to preview the summary. */
export async function decryptBackupPrefix(prefix: Buffer, password: string) {
  const { salt, iv } = decodeBackupHeader(prefix);
  const key = await deriveBackupKey(password, salt);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  return decipher.update(prefix.subarray(BACKUP_HEADER_BYTES));
}
