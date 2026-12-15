/**
 * Cloudflare R2 (S3-compatible) storage driver. Server-only.
 * The bucket is private: the browser uploads parts with presigned URLs and reads use short-lived
 * presigned GETs, so our servers never handle video bytes (CLAUDE.md rule 6).
 */
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  SIGNED_GET_TTL_SEC,
  SIGNED_PART_TTL_SEC,
  StorageError,
  type ObjectStorage,
  type StoredPart,
  type CompletedPart,
} from "./object-storage";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

function httpStatus(e: unknown): number | undefined {
  return (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
}

export function createR2Storage(config: R2Config): ObjectStorage {
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  const Bucket = config.bucket;

  return {
    driver: "r2",

    async createMultipart(key, mimeType) {
      const res = await client.send(
        new CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: mimeType }),
      );
      if (!res.UploadId) throw new Error("R2 did not return an upload id");
      return { uploadId: res.UploadId };
    },

    signPart(key, uploadId, partNumber) {
      return getSignedUrl(
        client,
        new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }),
        { expiresIn: SIGNED_PART_TTL_SEC },
      );
    },

    async listParts(key, uploadId) {
      const parts: (StoredPart & CompletedPart)[] = [];
      let marker: string | undefined;
      try {
        for (;;) {
          const res = await client.send(
            new ListPartsCommand({ Bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }),
          );
          for (const p of res.Parts ?? []) {
            if (p.PartNumber && p.ETag) parts.push({ partNumber: p.PartNumber, etag: p.ETag, sizeBytes: p.Size ?? 0 });
          }
          if (!res.IsTruncated || !res.NextPartNumberMarker) break;
          marker = res.NextPartNumberMarker;
        }
      } catch (e) {
        if ((e as { name?: string }).name === "NoSuchUpload" || httpStatus(e) === 404) {
          throw new StorageError("NOT_FOUND", "Upload not found");
        }
        throw e;
      }
      return parts.sort((a, b) => a.partNumber - b.partNumber);
    },

    async completeMultipart(key, uploadId, parts) {
      const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: { Parts: sorted.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
        }),
      );
    },

    async abortMultipart(key, uploadId) {
      await client.send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId }));
    },

    signGet(key, ttlSec = SIGNED_GET_TTL_SEC) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket, Key: key }), { expiresIn: ttlSec });
    },

    async getStream(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        if (!res.Body) throw new StorageError("NOT_FOUND", "Object not found");
        return res.Body.transformToWebStream() as ReadableStream<Uint8Array>;
      } catch (e) {
        if (httpStatus(e) === 404) throw new StorageError("NOT_FOUND", "Object not found");
        throw e;
      }
    },

    async head(key) {
      try {
        const res = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return { sizeBytes: res.ContentLength ?? 0, contentType: res.ContentType };
      } catch (e) {
        if (httpStatus(e) === 404) return null;
        throw e;
      }
    },

    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },

    async putObject(key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }));
    },
  };
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (needed for STORAGE_DRIVER=r2)`);
  return value;
}

export function createR2StorageFromEnv(): ObjectStorage {
  return createR2Storage({
    accountId: requireEnv("R2_ACCOUNT_ID"),
    accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
    bucket: requireEnv("R2_BUCKET"),
  });
}
