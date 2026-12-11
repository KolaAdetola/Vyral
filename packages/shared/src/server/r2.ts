/**
 * Cloudflare R2 (S3-compatible) helpers. Server-only: never import from client components.
 *
 * The bucket is private. The browser uploads straight to R2 with a short-lived presigned PUT, and
 * the worker reads with a short-lived presigned GET, so our servers never handle video bytes
 * (CLAUDE.md rule 6).
 */
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { VIDEO_LIMITS } from "../limits";

export const PRESIGN_PUT_TTL_SEC = 5 * 60;
export const PRESIGN_GET_TTL_SEC = 15 * 60;

type VideoMime = (typeof VIDEO_LIMITS.mimeTypes)[number];

let client: S3Client | undefined;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function r2(): S3Client {
  client ??= new S3Client({
    region: "auto",
    endpoint: `https://${requireEnv("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
    },
  });
  return client;
}

function bucket(): string {
  return requireEnv("R2_BUCKET");
}

/** Object key for a video. Prefixed by workspace so a key can't collide across tenants. */
export function videoKey(workspaceId: string, videoId: string, mimeType: VideoMime): string {
  const ext = mimeType === "video/quicktime" ? "mov" : "mp4";
  return `ws/${workspaceId}/videos/${videoId}.${ext}`;
}

/**
 * Presigned PUT. Content-Type and Content-Length are part of the signature, so the browser can't
 * upload a different type or a bigger file than the one the server validated.
 */
export async function presignPut(key: string, mimeType: VideoMime, sizeBytes: number) {
  return getSignedUrl(
    r2(),
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      ContentType: mimeType,
      ContentLength: sizeBytes,
    }),
    { expiresIn: PRESIGN_PUT_TTL_SEC, signableHeaders: new Set(["content-type", "content-length"]) },
  );
}

/** Short-lived GET URL for the worker (and, later, platforms that pull from a URL). */
export async function presignGet(key: string, expiresIn = PRESIGN_GET_TTL_SEC) {
  return getSignedUrl(r2(), new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn });
}

/** What actually landed in the bucket, so the server can re-validate after the upload. */
export async function headObject(
  key: string,
): Promise<{ sizeBytes: number; contentType?: string } | null> {
  try {
    const res = await r2().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return { sizeBytes: res.ContentLength ?? 0, contentType: res.ContentType };
  } catch (e) {
    const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return null;
    throw e;
  }
}
