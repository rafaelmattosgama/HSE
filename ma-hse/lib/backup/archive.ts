import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform, type TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";
import tar from "tar-stream";
import type { z } from "zod";
import { BackupError } from "@/lib/backup/errors";
import { backupObjectListSchema, backupSummarySchema, type BackupObjectEntry, type BackupSummary } from "@/lib/backup/format";

export const ARCHIVE_ENTRIES = {
  summary: "summary.json",
  database: "database.dump",
  objects: "objects.json",
  objectPrefix: "objects/",
} as const;

const MAX_JSON_ENTRY_BYTES = 64 * 1024 * 1024;

type TarEntry = Readable & { header: { name: string } };

class Sha256PassThrough extends Transform {
  private readonly hash = createHash("sha256");
  bytes = 0;

  _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
    this.hash.update(chunk);
    this.bytes += chunk.length;
    callback(null, chunk);
  }

  digest() {
    return this.hash.digest("hex");
  }
}

function addBuffer(pack: tar.Pack, name: string, buffer: Buffer) {
  return new Promise<void>((resolve, reject) => {
    pack.entry({ name, size: buffer.length }, buffer, (error) => (error ? reject(error) : resolve()));
  });
}

function addStream(pack: tar.Pack, name: string, size: number, body: Readable) {
  return new Promise<void>((resolve, reject) => {
    let finished = false;
    const onClose = () => {
      if (!finished) reject(new Error("Backup archive closed before the entry finished."));
    };
    pack.once("close", onClose);
    const entry = pack.entry({ name, size }, (error) => {
      finished = true;
      pack.off("close", onClose);
      if (error) reject(error);
      else resolve();
    });
    body.on("error", reject);
    body.pipe(entry);
  });
}

export type ArchiveObjectSource = { key: string; size: number };

export function writeBackupArchive(input: {
  summary: BackupSummary;
  databaseDumpPath: string;
  objects: ArchiveObjectSource[];
  openObject: (key: string) => Promise<{ body: Readable; contentType: string | null }>;
  onObject?: (done: number, total: number) => void;
}): Readable {
  const pack = tar.pack();
  // Sources currently being piped; destroyed if the pack fails or closes early so no file handle stays open.
  const active = new Set<Readable>();
  const release = () => {
    for (const source of active) source.destroy();
    active.clear();
  };
  pack.on("close", release);
  void (async () => {
    await addBuffer(pack, ARCHIVE_ENTRIES.summary, Buffer.from(JSON.stringify(input.summary)));
    const dumpSize = (await stat(/*turbopackIgnore: true*/ input.databaseDumpPath)).size;
    const dumpSource = createReadStream(/*turbopackIgnore: true*/ input.databaseDumpPath);
    active.add(dumpSource);
    await addStream(pack, ARCHIVE_ENTRIES.database, dumpSize, dumpSource);
    active.delete(dumpSource);
    const entries: BackupObjectEntry[] = [];
    for (const [index, object] of input.objects.entries()) {
      if (pack.destroyed) return;
      const { body, contentType } = await input.openObject(object.key);
      if (pack.destroyed) {
        body.destroy();
        return;
      }
      const hasher = new Sha256PassThrough();
      active.add(body);
      active.add(hasher);
      body.on("error", (error) => hasher.destroy(error));
      await addStream(pack, `${ARCHIVE_ENTRIES.objectPrefix}${index}`, object.size, body.pipe(hasher));
      active.delete(body);
      active.delete(hasher);
      entries.push({ index, key: object.key, size: object.size, sha256: hasher.digest(), contentType });
      input.onObject?.(index + 1, input.objects.length);
    }
    await addBuffer(pack, ARCHIVE_ENTRIES.objects, Buffer.from(JSON.stringify(entries)));
    pack.finalize();
  })().catch((error: unknown) => {
    release();
    pack.destroy(error instanceof Error ? error : new Error(String(error)));
  });
  return pack as unknown as Readable;
}

async function readEntryBuffer(entry: Readable, limit: number) {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of entry) {
    total += chunk.length;
    if (total > limit) throw new BackupError("BACKUP_INVALID_FORMAT", "Entrada do backup demasiado grande.");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function parseJsonEntry<T>(buffer: Buffer, schema: z.ZodType<T>, label: string): T {
  try {
    return schema.parse(JSON.parse(buffer.toString("utf8")));
  } catch {
    throw new BackupError("BACKUP_INVALID_FORMAT", `O ${label} do backup é inválido.`);
  }
}

function openExtract(stream: Readable) {
  const extract = tar.extract();
  stream.on("error", (error) => extract.destroy(error));
  // The input may have failed/closed already (its error event is gone): without this the extractor would wait forever.
  if (stream.errored || stream.destroyed) {
    extract.destroy(stream.errored ?? new Error("Backup stream closed before extraction."));
    return extract as unknown as AsyncIterable<TarEntry>;
  }
  stream.pipe(extract as unknown as NodeJS.WritableStream);
  return extract as unknown as AsyncIterable<TarEntry>;
}

export type ExtractedBackup = {
  summary: BackupSummary;
  objects: BackupObjectEntry[];
  databaseDumpPath: string;
  objectPath: (index: number) => string;
};

export async function extractBackupArchive(input: {
  stream: Readable;
  targetDir: string;
  onObject?: (done: number) => void;
}): Promise<ExtractedBackup> {
  // turbopackIgnore: runtime work-dir paths; without it Turbopack traces the whole project into the server bundle.
  const objectsDir = path.join(/*turbopackIgnore: true*/ input.targetDir, "objects");
  await mkdir(objectsDir, { recursive: true });
  const databaseDumpPath = path.join(/*turbopackIgnore: true*/ input.targetDir, ARCHIVE_ENTRIES.database);
  const objectPath = (index: number) => path.join(/*turbopackIgnore: true*/ objectsDir, String(index));
  const hashes = new Map<number, { sha256: string; size: number }>();
  let summary: BackupSummary | null = null;
  let objects: BackupObjectEntry[] | null = null;
  let hasDatabase = false;

  try {
  for await (const entry of openExtract(input.stream)) {
    const name = entry.header.name;
    const objectIndex = name.startsWith(ARCHIVE_ENTRIES.objectPrefix) ? name.slice(ARCHIVE_ENTRIES.objectPrefix.length) : null;
    if (name === ARCHIVE_ENTRIES.summary) {
      summary = parseJsonEntry(await readEntryBuffer(entry, MAX_JSON_ENTRY_BYTES), backupSummarySchema, "resumo");
    } else if (name === ARCHIVE_ENTRIES.objects) {
      objects = parseJsonEntry(await readEntryBuffer(entry, MAX_JSON_ENTRY_BYTES), backupObjectListSchema, "índice de anexos");
    } else if (name === ARCHIVE_ENTRIES.database) {
      await pipeline(entry, createWriteStream(databaseDumpPath));
      hasDatabase = true;
    } else if (objectIndex !== null && /^\d+$/.test(objectIndex)) {
      const index = Number(objectIndex);
      const hasher = new Sha256PassThrough();
      await pipeline(entry, hasher, createWriteStream(objectPath(index)));
      hashes.set(index, { sha256: hasher.digest(), size: hasher.bytes });
      input.onObject?.(hashes.size);
    } else {
      throw new BackupError("BACKUP_INVALID_FORMAT", `Entrada inesperada no backup: ${name.slice(0, 80)}`);
    }
  }
  } catch (error) {
    input.stream.destroy();
    throw error;
  }

  if (!summary || !objects || !hasDatabase) {
    throw new BackupError("BACKUP_INVALID_FORMAT", "O backup está incompleto.");
  }
  if (objects.length !== hashes.size) {
    throw new BackupError("BACKUP_CORRUPTED", "O número de anexos não corresponde ao índice do backup.");
  }
  for (const object of objects) {
    const actual = hashes.get(object.index);
    if (!actual || actual.sha256 !== object.sha256 || actual.size !== object.size) {
      throw new BackupError("BACKUP_CORRUPTED", `Anexo danificado no backup: ${object.key.slice(0, 120)}`);
    }
  }
  return { summary, objects, databaseDumpPath, objectPath };
}

/** Reads only the first entry (summary.json); works on a truncated prefix of the archive. */
export async function readBackupSummary(stream: Readable): Promise<BackupSummary> {
  try {
    for await (const entry of openExtract(stream)) {
      if (entry.header.name !== ARCHIVE_ENTRIES.summary) break;
      return parseJsonEntry(await readEntryBuffer(entry, MAX_JSON_ENTRY_BYTES), backupSummarySchema, "resumo");
    }
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError("BACKUP_INVALID_FORMAT", "O backup não começa pelo resumo.");
  } finally {
    stream.destroy();
  }
  throw new BackupError("BACKUP_INVALID_FORMAT", "O backup não começa pelo resumo.");
}
