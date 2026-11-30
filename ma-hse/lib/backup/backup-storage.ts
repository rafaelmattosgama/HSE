import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
  type CompletedPart,
} from "@aws-sdk/client-s3";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BACKUP_TEMP_FILE_TTL_MS } from "@/lib/backup/constants";
import { BackupError } from "@/lib/backup/errors";
import { env } from "@/lib/env";
import { StorageService } from "@/lib/services/storage-service";

const FILE_PART_BYTES = 64 * 1024 * 1024;

export const BACKUP_KEYS = {
  export: (id: string) => `exports/${id}.mxbk`,
  upload: (id: string) => `uploads/${id}.mxbk`,
  preRestore: "pre-restore/latest.mxbk",
} as const;

function s3() {
  return StorageService.client;
}

function isNotFound(error: unknown) {
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return candidate?.name === "NoSuchKey"
    || candidate?.name === "NotFound"
    || candidate?.name === "NoSuchBucket"
    || candidate?.$metadata?.httpStatusCode === 404;
}

function notFoundError() {
  return new BackupError("BACKUP_NOT_FOUND", "Ficheiro de backup não encontrado ou expirado.");
}

export async function ensureBackupBucket() {
  try {
    await s3().send(new HeadBucketCommand({ Bucket: env.S3_BACKUP_BUCKET }));
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await s3().send(new CreateBucketCommand({ Bucket: env.S3_BACKUP_BUCKET }));
  }
}

async function uploadFile(bucket: string, key: string, filePath: string, contentType: string) {
  const { size } = await stat(filePath);
  if (size <= FILE_PART_BYTES) {
    await s3().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(filePath), ContentLength: size, ContentType: contentType }));
    return;
  }
  const { UploadId } = await s3().send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }));
  if (!UploadId) throw new Error("O armazenamento não devolveu UploadId.");
  try {
    const parts: CompletedPart[] = [];
    const handle = await open(filePath, "r");
    try {
      for (let offset = 0, partNumber = 1; offset < size; offset += FILE_PART_BYTES, partNumber += 1) {
        const length = Math.min(FILE_PART_BYTES, size - offset);
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, offset);
        const { ETag } = await s3().send(new UploadPartCommand({ Bucket: bucket, Key: key, UploadId, PartNumber: partNumber, Body: buffer, ContentLength: length }));
        parts.push({ ETag, PartNumber: partNumber });
      }
    } finally {
      await handle.close();
    }
    await s3().send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId, MultipartUpload: { Parts: parts } }));
  } catch (error) {
    await s3().send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId })).catch(() => undefined);
    throw error;
  }
}

export function uploadFileToBackupBucket(key: string, filePath: string) {
  return uploadFile(env.S3_BACKUP_BUCKET, key, filePath, "application/octet-stream");
}

export async function getBackupObjectStream(key: string) {
  try {
    const response = await s3().send(new GetObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key }));
    if (!response.Body) throw notFoundError();
    return { body: response.Body as Readable, size: response.ContentLength ?? null };
  } catch (error) {
    if (isNotFound(error)) throw notFoundError();
    throw error;
  }
}

export async function downloadBackupObjectToFile(key: string, filePath: string) {
  const { body } = await getBackupObjectStream(key);
  await pipeline(body, createWriteStream(filePath));
}

export async function readBackupObjectPrefix(key: string, bytes: number) {
  try {
    const response = await s3().send(new GetObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return Buffer.from((await response.Body?.transformToByteArray()) ?? []);
  } catch (error) {
    if (isNotFound(error)) throw notFoundError();
    throw error;
  }
}

export async function headBackupObject(key: string) {
  try {
    const response = await s3().send(new HeadObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key }));
    return { size: response.ContentLength ?? 0, lastModified: response.LastModified ?? null };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

export async function deleteBackupObject(key: string) {
  await s3().send(new DeleteObjectCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key }));
}

async function listObjects(bucket: string, prefix?: string) {
  const objects: Array<{ key: string; size: number; lastModified: Date | null }> = [];
  let token: string | undefined;
  do {
    const page = await s3().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }));
    for (const item of page.Contents ?? []) {
      if (item.Key) objects.push({ key: item.Key, size: item.Size ?? 0, lastModified: item.LastModified ?? null });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return objects;
}

async function deleteKeys(bucket: string, keys: string[]) {
  for (let start = 0; start < keys.length; start += 1000) {
    const batch = keys.slice(start, start + 1000);
    await s3().send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }));
  }
}

export async function deleteExpiredBackupObjects(now = Date.now()) {
  const candidates = [
    ...(await listObjects(env.S3_BACKUP_BUCKET, "exports/")),
    ...(await listObjects(env.S3_BACKUP_BUCKET, "uploads/")),
  ];
  const expired = candidates
    .filter((object) => object.lastModified && now - object.lastModified.getTime() > BACKUP_TEMP_FILE_TTL_MS)
    .map((object) => object.key);
  await deleteKeys(env.S3_BACKUP_BUCKET, expired);
  await abortStaleMultipartUploads(now);
  return expired.length;
}

// Browser uploads that were never completed leave pending multipart uploads behind.
async function abortStaleMultipartUploads(now: number) {
  let keyMarker: string | undefined;
  let uploadIdMarker: string | undefined;
  do {
    const page = await s3().send(new ListMultipartUploadsCommand({ Bucket: env.S3_BACKUP_BUCKET, Prefix: "uploads/", KeyMarker: keyMarker, UploadIdMarker: uploadIdMarker }));
    for (const upload of page.Uploads ?? []) {
      if (upload.Key && upload.UploadId && upload.Initiated && now - upload.Initiated.getTime() > BACKUP_TEMP_FILE_TTL_MS) {
        await s3().send(new AbortMultipartUploadCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: upload.Key, UploadId: upload.UploadId })).catch(() => undefined);
      }
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    uploadIdMarker = page.IsTruncated ? page.NextUploadIdMarker : undefined;
  } while (keyMarker || uploadIdMarker);
}

// Browser uploads: each part goes through the app (never straight to MinIO).
export async function startBackupUpload(key: string) {
  const { UploadId } = await s3().send(new CreateMultipartUploadCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, ContentType: "application/octet-stream" }));
  if (!UploadId) throw new Error("O armazenamento não devolveu UploadId.");
  return UploadId;
}

export async function uploadBackupPart(key: string, s3UploadId: string, partNumber: number, body: Buffer) {
  await s3().send(new UploadPartCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId, PartNumber: partNumber, Body: body, ContentLength: body.length }));
}

export async function completeBackupUpload(key: string, s3UploadId: string) {
  const parts: CompletedPart[] = [];
  let marker: string | undefined;
  do {
    const page = await s3().send(new ListPartsCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId, PartNumberMarker: marker }));
    for (const part of page.Parts ?? []) parts.push({ PartNumber: part.PartNumber, ETag: part.ETag });
    marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
  } while (marker);
  if (parts.length === 0) throw new BackupError("BACKUP_INVALID_FORMAT", "O ficheiro carregado está vazio.");
  parts.sort((left, right) => (left.PartNumber ?? 0) - (right.PartNumber ?? 0));
  await s3().send(new CompleteMultipartUploadCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId, MultipartUpload: { Parts: parts } }));
}

export async function abortBackupUpload(key: string, s3UploadId: string) {
  await s3().send(new AbortMultipartUploadCommand({ Bucket: env.S3_BACKUP_BUCKET, Key: key, UploadId: s3UploadId })).catch(() => undefined);
}

// Attachments bucket (the data being backed up / restored).
export async function listAttachmentObjects() {
  return (await listObjects(env.S3_BUCKET)).map(({ key, size }) => ({ key, size }));
}

export async function openAttachmentObject(key: string) {
  const response = await s3().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  if (!response.Body) throw new Error(`Anexo sem conteúdo: ${key}`);
  return { body: response.Body as Readable, contentType: response.ContentType ?? null };
}

export function putAttachmentObject(key: string, filePath: string, contentType: string | null) {
  return uploadFile(env.S3_BUCKET, key, filePath, contentType ?? "application/octet-stream");
}

export function deleteAttachmentObjects(keys: string[]) {
  return deleteKeys(env.S3_BUCKET, keys);
}
