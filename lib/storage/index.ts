import "server-only";
import { LocalStorage } from "./local";
import { S3Storage } from "./s3";

/**
 * Storage abstraction for plant image derivatives.
 *
 * Keys are always "<plantId>/<filename>" (e.g. "abc-123/<uuid>-card.webp").
 * Two drivers exist:
 *   - "local" (default): files on local disk under IMAGES_DIR. This is the
 *     self-host experience — no external dependency.
 *   - "s3": any S3-compatible object store (Cloudflare R2, MinIO, AWS S3) for
 *     the managed / horizontally-scaled tier, where instances share no disk.
 *
 * The driver is chosen once, at module load, from STORAGE_DRIVER.
 */
export interface Storage {
  /** Write bytes at `key`, overwriting any existing object. */
  put(key: string, data: Buffer | Uint8Array, contentType: string): Promise<void>;
  /** Read bytes at `key`, or null if the object does not exist. */
  get(key: string): Promise<Buffer | null>;
  /** Delete the object at `key`. A missing object is not an error. */
  delete(key: string): Promise<void>;
  /** Delete every object under `prefix` (e.g. one plant's whole folder). */
  deletePrefix(prefix: string): Promise<void>;
  /** List the keys under `prefix` (used by export). */
  list(prefix: string): Promise<string[]>;
  /**
   * A URL the browser can fetch the object from.
   *   - local: the in-app "/api/images/<key>" path (served by the route, which
   *     enforces the ownership check).
   *   - s3: a short-lived presigned GET URL.
   */
  publicUrl(key: string): Promise<string>;
}

function makeStorage(): Storage {
  const driver = process.env.STORAGE_DRIVER?.trim() || "local";
  switch (driver) {
    case "s3":
      return new S3Storage();
    case "local":
      return new LocalStorage();
    default:
      throw new Error("Unknown STORAGE_DRIVER. Use local or s3.");
  }
}

/** Process-wide storage singleton, selected by STORAGE_DRIVER. */
export const storage: Storage = makeStorage();
