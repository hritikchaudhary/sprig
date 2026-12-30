import "server-only";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Storage } from "./index";

/**
 * S3-compatible object storage for the managed / scaled tier. Works with
 * Cloudflare R2, MinIO, and AWS S3.
 *
 * Env:
 *   S3_BUCKET             (required) bucket name
 *   S3_ENDPOINT           (required for R2/MinIO) e.g. https://<acct>.r2.cloudflarestorage.com
 *   S3_REGION             default "auto" (R2 ignores it; MinIO/AWS use it)
 *   S3_ACCESS_KEY_ID      (required) access key
 *   S3_SECRET_ACCESS_KEY  (required) secret key
 *   S3_FORCE_PATH_STYLE   "true" for MinIO (path-style addressing)
 *
 * Keys are stored verbatim ("<plantId>/<filename>").
 */

const PRESIGN_EXPIRY_SECONDS = 60 * 60; // ~1h

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `STORAGE_DRIVER=s3 requires ${name} to be set in the environment`,
    );
  }
  return value;
}

export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    this.bucket = requireEnv("S3_BUCKET");
    const accessKeyId = requireEnv("S3_ACCESS_KEY_ID");
    const secretAccessKey = requireEnv("S3_SECRET_ACCESS_KEY");
    this.client = new S3Client({
      region: process.env.S3_REGION?.trim() || "auto",
      endpoint: process.env.S3_ENDPOINT?.trim() || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  async put(
    key: string,
    data: Buffer | Uint8Array,
    contentType: string,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
      }),
    );
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!res.Body) return null;
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      );
    } catch (err) {
      if (isNotFound(err)) return;
      throw err;
    }
  }

  async deletePrefix(prefix: string): Promise<void> {
    const keys = await this.list(prefix);
    if (keys.length === 0) return;
    // DeleteObjects caps at 1000 keys per request; chunk to stay under the limit.
    for (let i = 0; i < keys.length; i += 1000) {
      const chunk = keys.slice(i, i + 1000);
      const result = await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      // A successful HTTP response can still contain per-object rejections.
      if (result.Errors?.length) throw new Error("Image cleanup was incomplete.");
    }
  }

  async list(prefix: string): Promise<string[]> {
    // A plant folder is "<plantId>/"; normalize so we match objects under it
    // rather than sibling keys that merely share a string prefix.
    const listPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
    const keys: string[] = [];
    let continuationToken: string | undefined;
    do {
      const res = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: listPrefix,
          ContinuationToken: continuationToken,
        }),
      );
      for (const obj of res.Contents ?? []) {
        if (obj.Key) keys.push(obj.Key);
      }
      continuationToken = res.IsTruncated
        ? res.NextContinuationToken
        : undefined;
    } while (continuationToken);
    return keys;
  }

  async publicUrl(key: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: PRESIGN_EXPIRY_SECONDS },
    );
  }
}

/** True for the S3 "object/key does not exist" family of errors. */
function isNotFound(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name;
  if (name === "NoSuchKey" || name === "NotFound") return true;
  const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata
    ?.httpStatusCode;
  return status === 404;
}
