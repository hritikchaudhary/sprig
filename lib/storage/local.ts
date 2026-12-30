import "server-only";
import path from "node:path";
import fs from "node:fs/promises";
import { IMAGES_DIR } from "@/lib/db";
import type { Storage } from "./index";

/**
 * Local-disk storage rooted at IMAGES_DIR. Keys map directly onto the existing
 * on-disk layout (`IMAGES_DIR/<plantId>/<filename>`), so this driver is a
 * drop-in for the pre-abstraction filesystem code with no data migration.
 */
export class LocalStorage implements Storage {
  /**
   * Resolve a storage key to an absolute path that is guaranteed to live inside
   * IMAGES_DIR. Mirrors the zip-slip containment used by the import route: any
   * key that is absolute, contains a ".." segment, or otherwise escapes the
   * root resolves to null and is rejected by the caller.
   */
  private resolveKey(key: string): string | null {
    if (key.length === 0) return null;
    if (path.isAbsolute(key) || /^[a-zA-Z]:[\\/]/.test(key)) return null;

    const segments = key.split(/[\\/]/);
    if (segments.some((s) => s === "..")) return null;
    if (segments.some((s) => s.length === 0)) return null;

    const base = path.resolve(IMAGES_DIR);
    const dest = path.resolve(base, ...segments);
    if (dest === base) return null;
    if (!dest.startsWith(base + path.sep)) return null;
    return dest;
  }

  private resolvePrefix(prefix: string): string | null {
    if (prefix.length === 0) return null;
    if (path.isAbsolute(prefix) || /^[a-zA-Z]:[\\/]/.test(prefix)) return null;

    const segments = prefix.split(/[\\/]/).filter((s) => s.length > 0);
    if (segments.length === 0) return null;
    if (segments.some((s) => s === "..")) return null;

    const base = path.resolve(IMAGES_DIR);
    const dest = path.resolve(base, ...segments);
    if (dest === base) return null;
    if (!dest.startsWith(base + path.sep)) return null;
    return dest;
  }

  async put(
    key: string,
    data: Buffer | Uint8Array,
    _contentType: string,
  ): Promise<void> {
    const dest = this.resolveKey(key);
    if (!dest) throw new Error(`Unsafe storage key: ${key}`);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, data);
  }

  async get(key: string): Promise<Buffer | null> {
    const dest = this.resolveKey(key);
    if (!dest) return null;
    try {
      return await fs.readFile(dest);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const dest = this.resolveKey(key);
    if (!dest) return;
    try {
      await fs.unlink(dest);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return;
      throw err;
    }
  }

  async deletePrefix(prefix: string): Promise<void> {
    const dir = this.resolvePrefix(prefix);
    if (!dir) return;
    await fs.rm(dir, { recursive: true, force: true });
  }

  async list(prefix: string): Promise<string[]> {
    const dir = this.resolvePrefix(prefix);
    if (!dir) return [];
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
      throw err;
    }
    // Normalize the prefix to a "<...>/" key segment regardless of trailing slash.
    const keyPrefix = prefix.replace(/\/+$/, "");
    return names.map((name) => `${keyPrefix}/${name}`);
  }

  async publicUrl(key: string): Promise<string> {
    return `/api/images/${key}`;
  }
}
