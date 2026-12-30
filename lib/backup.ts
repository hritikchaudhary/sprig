import "server-only";
import JSZip from "jszip";
import { openBackup } from "@/lib/backup-archive";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { unscopedDb as db, IMAGES_DIR, type DB } from "@/lib/db";
import { storage } from "@/lib/storage";
import { err, ok } from "@/lib/result";
import { hasOwnerConflict } from "@/lib/garden-ownership";
import { CareProfileSchema } from "@/lib/ai/schemas";
import { captureError } from "@/lib/logger";
import {
  plants,
  species,
  rooms,
  photos,
  notes,
  schedules,
  careLog,
  tasks,
  tags,
  plantTags,
  collections,
  plantCollections,
  settings,
  wishlist,
} from "@/db/schema";
export const TABLES = {
  rooms,
  species,
  plants,
  photos,
  notes,
  schedules,
  careLog,
  tasks,
  tags,
  plantTags,
  collections,
  plantCollections,
  settings,
  wishlist,
} as const;

type TableKey = keyof typeof TABLES;

// First check the envelope (including legacy, unversioned archives).
// checkRows then validates required sections, every column and relationships
// before any data is staged or the replacement button becomes available.
const rowSchema = z.record(z.string(), z.unknown());
const tableArraySchema = z.array(rowSchema);

export const importPayloadSchema = z
  .object({
    rooms: tableArraySchema.optional(),
    species: tableArraySchema.optional(),
    plants: tableArraySchema.optional(),
    photos: tableArraySchema.optional(),
    notes: tableArraySchema.optional(),
    schedules: tableArraySchema.optional(),
    careLog: tableArraySchema.optional(),
    tasks: tableArraySchema.optional(),
    tags: tableArraySchema.optional(),
    plantTags: tableArraySchema.optional(),
    collections: tableArraySchema.optional(),
    plantCollections: tableArraySchema.optional(),
    settings: tableArraySchema.optional(),
    wishlist: tableArraySchema.optional(),
    version: z.literal(2).optional(),
  })
  .strict();

export type ImportPayload = z.infer<typeof importPayloadSchema>;

/**
 * Parse + validate a raw plants.json string. Returns a discriminated result
 * so callers can produce a 400 without any DB side effects.
 */
export function parseImportPayload(
  raw: string,
): { ok: true; payload: ImportPayload } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "plants.json is not valid JSON" };
  }
  const result = importPayloadSchema.safeParse(json);
  if (!result.success) {
    return { ok: false, error: "plants.json failed schema validation" };
  }
  return { ok: true, payload: result.data };
}

/* =========================================================================
 * Zip-slip path safety — pure & unit-testable
 * =======================================================================*/

/**
 * Resolve a zip image entry name to a safe absolute destination path that is
 * guaranteed to live inside `imagesDir`. Returns null for any entry that:
 *   - is not under the "images/" prefix,
 *   - contains a ".." traversal segment,
 *   - is an absolute path,
 *   - or otherwise resolves outside `imagesDir`.
 *
 * Symlink entries are handled separately by the caller (we never write zip
 * entries flagged as the zip's own directory entries, and we create only
 * regular files, so a malicious symlink entry cannot be materialized here).
 */
export function safeImageDestPath(entryName: string, imagesDir: string): string | null {
  if (!entryName.startsWith("images/")) return null;

  const rel = entryName.slice("images/".length);
  if (rel.length === 0) return null;

  // Reject absolute paths (POSIX and Windows-style) outright.
  if (path.isAbsolute(rel) || /^[a-zA-Z]:[\\/]/.test(rel)) return null;

  // Normalize on forward slashes; reject any traversal segment.
  const segments = rel.split(/[\\/]/);
  if (segments.some((s) => s === "..")) return null;
  if (segments.some((s) => s.length === 0)) return null; // empty / trailing slash

  const baseResolved = path.resolve(imagesDir);
  const dest = path.resolve(baseResolved, ...segments);

  // Final containment check: dest must be strictly inside imagesDir.
  if (dest === baseResolved) return null;
  if (!dest.startsWith(baseResolved + path.sep)) return null;

  return dest;
}

const keys = Object.keys(TABLES) as TableKey[];
const scoped = keys.filter((key) => key !== "species");
const sizes = ["thumb", "card", "full"] as const;
const MiB = 1024 * 1024;
export const maxBackup = 100 * MiB;
const maxExpanded = 160 * MiB;
type Row = Record<string, unknown>;
type Garden = Record<TableKey, Row[]>;
const references: Record<string, TableKey> = {
  plantId: "plants",
  parentPlantId: "plants",
  roomId: "rooms",
  speciesId: "species",
  heroPhotoId: "photos",
  photoId: "photos",
  tagId: "tags",
  collectionId: "collections",
  scheduleId: "schedules",
};

function checkRows(data: ImportPayload) {
  const missing = keys.filter((key) => !data[key] && (data.version || key !== "wishlist"));
  if (missing.length) return err("Missing sections: " + missing.join(", ") + ". Nothing was replaced.");
  if (data.settings!.length !== 1) return err("Expected exactly one garden settings record.");
  const owners = new Set<unknown>();
  const scheduleKeys = new Set<string>();
  const referenced = new Set(data.plants!.map((row) => row.speciesId));
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  const issues = CareProfileSchema.shape.common_issues;
  const indexes = new Map<TableKey, Map<unknown, Row>>();
  for (const key of keys) {
    const rows = data[key] ?? [];
    if (rows.length > 50000) return err(`Too many rows in ${key}.`);
    const columns = getTableColumns(TABLES[key]);
    const index = new Map<unknown, Row>();
    indexes.set(key, index);
    const names = new Set<string>();
    for (const row of rows) {
      if (Object.keys(row).some((field) => !Object.hasOwn(columns, field)))
        return err(`Unknown field in ${key}.`);
      for (const [field, column] of Object.entries(columns)) {
        const value = row[field];
        if (
          data.version &&
          !Object.hasOwn(row, field) &&
          !((key === "plants" || key === "photos") && field === "requestId")
        )
          return err(`Incomplete record in ${key}.${field}.`);
        if (value == null) {
          if (column.notNull && !(key === "schedules" && field === "revision" && !data.version))
            return err(`Missing ${key}.${field}.`);
          continue;
        }
        if (
          (column.dataType !== "json" && typeof value !== column.dataType) ||
          (column.enumValues?.length && !column.enumValues.includes(String(value))) ||
          (typeof value === "string" && (value.includes("\0") || value.length > 100000)) ||
          (typeof value === "number" &&
            (!Number.isFinite(value) ||
              (column.columnType === "PgInteger" &&
                (!Number.isInteger(value) || Math.abs(value) > 2147483647)) ||
              (column.columnType === "PgBigInt53" &&
                (!Number.isSafeInteger(value) || Math.abs(value) > 8640000000000000))))
        ) {
          return err(`Invalid ${key}.${field}.`);
        }
      }
      if ("id" in columns && (typeof row.id !== "string" || !/^[\w-]{1,128}$/.test(row.id)))
        return err(`Invalid ID in ${key}.`);
      if (key !== "species") {
        if (!row.userId) return err(`Missing garden owner in ${key}.`);
        owners.add(row.userId);
      }
      const id = row.id ?? JSON.stringify([row.plantId, row.tagId ?? row.collectionId]);
      if (index.has(id)) return err(`Duplicate record in ${key}.`);
      index.set(id, row);
      const name = row.name ?? row.nickname ?? row.title ?? row.canonicalName;
      if (typeof name === "string") {
        if (!name.trim()) return err(`Blank name in ${key}.`);
        if (["species", "rooms", "tags", "collections"].includes(key) && names.has(name))
          return err(`Duplicate name in ${key}.`);
        names.add(name);
      }
      if (key === "species") {
        if (data.version && !referenced.has(row.id))
          return err("The catalog includes species outside this garden.");
        if (
          (row.commonIssues != null && !issues.safeParse(row.commonIssues).success) ||
          (row.careProfile != null && !CareProfileSchema.safeParse(row.careProfile).success)
        )
          return err("Invalid species care data.");
      }
      if (
        key === "plants" &&
        row.healthScore != null &&
        (Number(row.healthScore) < 0 || Number(row.healthScore) > 100)
      )
        return err("Invalid care estimate.");
      if (key === "schedules") {
        if (Number(row.intervalDays) < 1 || Number(row.intervalDays) > 3650)
          return err("Invalid schedule interval.");
        const identity = JSON.stringify([row.plantId, row.taskType, row.customLabel ?? null]);
        if (scheduleKeys.has(identity))
          return err("Duplicate care schedule. Review this backup before restoring.");
        scheduleKeys.add(identity);
      }
      if (
        key === "photos" &&
        (row.filename !== row.id + "-full.webp" || Number(row.width) <= 0 || Number(row.height) <= 0)
      )
        return err("Invalid photo record.");
      if (key === "settings") {
        const times = [row.quietHoursStart, row.quietHoursEnd, row.digestAt, row.autoOptimizeAt];
        if (
          ![0, 1].includes(Number(row.weekStart)) ||
          Math.abs(Number(row.homeLat)) > 90 ||
          Math.abs(Number(row.homeLon)) > 180 ||
          (row.homeLat == null) !== (row.homeLon == null) ||
          Number(row.autoOptimizeDay) < 0 ||
          Number(row.autoOptimizeDay) > 6 ||
          times.some((value) => value != null && !clock.test(String(value)))
        )
          return err("Invalid location or reminder settings.");
      }
    }
  }
  if (owners.size !== 1) return err("This ZIP contains more than one garden.");
  for (const key of keys)
    for (const row of data[key] ?? []) {
      for (const [field, table] of Object.entries(references)) {
        if (row[field] == null) continue;
        const parent = indexes.get(table)?.get(row[field]);
        // Historical entries may refer to a schedule removed since logging.
        if (field === "scheduleId" && !parent) continue;
        if (
          !parent ||
          (field === "heroPhotoId" && parent.plantId !== row.id) ||
          ((field === "photoId" || field === "scheduleId") && parent.plantId !== row.plantId) ||
          (field === "parentPlantId" && row.id === row.parentPlantId)
        )
          return err(`Broken reference in ${key}.${field}.`);
      }
    }
  // Check each parent chain once, without recursion on untrusted input.
  const checked = new Set<unknown>();
  for (const plant of data.plants!) {
    const chain = new Set<unknown>();
    let current: Row | undefined = plant;
    while (current && !checked.has(current.id)) {
      if (chain.has(current.id)) return err("A cutting cannot be its own ancestor.");
      chain.add(current.id);
      current = indexes.get("plants")!.get(current.parentPlantId);
    }
    for (const id of chain) checked.add(id);
  }
  return ok({ ...data, wishlist: data.wishlist ?? [] } as Garden);
}

function photoKey(row: Row, size: string) {
  return `${row.plantId}/${row.id}-${size}.webp`;
}

async function validateArchive(bytes: Buffer, userId: string) {
  if (bytes.length > maxBackup) return err("Backup exceeds 100 MB.");
  try {
    const archive = await openBackup(bytes, maxExpanded);
    if (!archive.ok) return archive;
    const { zip, entries, read } = archive.data;
    const json = zip.file("plants.json");
    if (!json) return err("Missing plants.json.");
    const manifest = await read(json, 12 * MiB);
    if (!manifest.ok) return manifest;
    const raw = manifest.data;
    const parsed = parseImportPayload(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    if (!parsed.ok) return err(parsed.error);
    const checked = checkRows(parsed.payload);
    if (!checked.ok) return checked;
    const data = checked.data;
    const expected = new Map(
      data.photos.flatMap((photo) =>
        sizes.map((size) => [photoKey(photo, size), size === "full" ? photo.sizeBytes : null] as const),
      ),
    );
    const images = new Map<string, Buffer>();
    let remaining = maxExpanded - raw.length;
    for (const entry of entries) {
      if (entry.dir) continue;
      if (entry.name === "plants.json") continue;
      const key = entry.name.slice("images/".length);
      if (!safeImageDestPath(entry.name, IMAGES_DIR) || !expected.has(key))
        return err("Unexpected image or archive entry.");
      const imageFile = await read(entry, Math.min(remaining, 16 * MiB));
      if (!imageFile.ok) return imageFile;
      const image = imageFile.data;
      const recorded = expected.get(key);
      if (recorded != null && image.length !== recorded)
        return err("A full-size photo does not match its record. Check the original backup.");
      remaining -= image.length;
      const decoder = sharp(image, { limitInputPixels: 1920 * 1920, failOn: "warning" });
      const meta = await decoder.metadata();
      if (meta.format !== "webp" || (meta.pages ?? 1) > 1) return err("Expected a single WebP image.");
      await decoder.resize(1, 1).toBuffer();
      images.set(key, image);
    }
    if (images.size !== expected.size)
      return err(`Missing ${expected.size - images.size} image files. Nothing was replaced.`);
    const legacy = !parsed.payload.version;
    const summary = {
      version: legacy ? 1 : 2,
      counts: Object.fromEntries(keys.map((key) => [key, data[key].length])),
      missing: parsed.payload.wishlist ? [] : ["wishlist"],
      images: images.size,
      weatherLocation:
        data.settings[0].homeLat == null
          ? null
          : String(data.settings[0].homeCity ?? "")
              .trim()
              .slice(0, 120) || "Saved coordinates",
      aiEnabled: data.settings[0].aiEnabled !== false,
      autoOptimizeEnabled: data.settings[0].autoOptimizeEnabled === true,
      confirmation: createHash("sha256").update(userId).update(bytes).digest("hex"),
    };
    return ok({ data, images, summary });
  } catch {
    return err("Unreadable, oversized or damaged ZIP or image. Check the backup and try again.");
  }
}

export const changedGarden =
  "The file, account or garden changed. Nothing was replaced. Check the ZIP again before restoring.";

// Counts alone miss an edit to a note, schedule or other existing record.
// PostgreSQL gives each row version the writing transaction's xmin. Compare
// the sorted versions for every owned table in one snapshot, even for link
// tables without timestamps. This short-lived check never enters the ZIP.
async function destination(source: Pick<DB, "execute">, userId: string) {
  const queries = scoped.map((key) => {
    const table = TABLES[key];
    return sql`SELECT ${key}::text AS section, count(*)::int AS n,
      string_agg(xmin::text, ',' ORDER BY xmin::text) AS versions
      FROM ${table} WHERE ${table.userId} = ${userId}`;
  });
  const { rows } = await source.execute<{ section: string; n: number; versions: string | null }>(
    sql`${sql.join(queries, sql` UNION ALL `)} ORDER BY section`,
  );
  const counts = Object.fromEntries(rows.map(({ section, n }) => [section, n]));
  return {
    revision: createHash("sha256")
      .update(JSON.stringify([userId, rows]))
      .digest("hex"),
    inventory: { plants: counts.plants, photos: counts.photos, wishlist: counts.wishlist },
  };
}

export async function inspectBackup(bytes: Buffer, userId: string) {
  const checked = await validateArchive(bytes, userId);
  if (!checked.ok) return checked;
  const { revision, inventory } = await destination(db, userId);
  const { summary } = checked.data;
  return ok({
    ...checked.data,
    revision,
    summary: {
      ...summary,
      inventory,
      confirmation: createHash("sha256").update(summary.confirmation).update(revision).digest("hex"),
    },
  });
}

type Verified = Extract<Awaited<ReturnType<typeof inspectBackup>>, { ok: true }>["data"];

// New IDs give staged objects private, collision-free final paths. No existing
// image is modified before commit, even when importing from a different account.
export async function restoreBackup({ data, images, summary, revision }: Verified, userId: string) {
  const ids = new Map<TableKey, Map<unknown, string>>();
  for (const key of keys) ids.set(key, new Map(data[key].map((r) => [r.id, crypto.randomUUID()])));
  const staged: string[] = [];
  const previous: string[] = [];
  const conflict =
    "Some records in this garden have conflicting ownership. Ask the operator to reconcile them before restoring. Nothing was replaced.";
  let committing = false;
  try {
    if (await hasOwnerConflict(db, userId)) return err(conflict);
    for (const photo of data.photos)
      for (const size of sizes) {
        const key = photoKey(
          { id: ids.get("photos")!.get(photo.id), plantId: ids.get("plants")!.get(photo.plantId) },
          size,
        );
        const bytes = images.get(photoKey(photo, size))!;
        staged.push(key);
        await storage.put(key, bytes, "image/webp");
        if (!(await storage.get(key))?.equals(bytes)) throw Error("Storage verification failed");
      }
    const applied = await db.transaction(
      async (tx) => {
        // Recheck relationships in the same snapshot as deletion. A concurrent
        // edit must never let a cascade cross into a second garden.
        if ((await destination(tx, userId)).revision !== revision) return changedGarden;
        if (await hasOwnerConflict(tx, userId)) return conflict;
        const replace = scoped.filter((key) => !summary.missing.includes(key));
        const old = await tx.select().from(photos).where(eq(photos.userId, userId));
        for (const row of old) for (const size of sizes) previous.push(photoKey(row, size));
        const used = new Set(data.plants.map((r) => r.speciesId));
        for (const row of data.species.filter((r) => used.has(r.id))) {
          const canonicalName = String(row.canonicalName);
          await tx
            .insert(species)
            .values({ ...row, id: ids.get("species")!.get(row.id), canonicalName })
            .onConflictDoNothing();
          const [resolved] = await tx
            .select({ id: species.id })
            .from(species)
            .where(eq(species.canonicalName, canonicalName));
          ids.get("species")!.set(row.id, resolved.id);
        }
        for (const key of [...replace].reverse()) {
          const table = TABLES[key];
          await tx.delete(table).where(eq(table.userId, userId));
        }
        for (const key of replace) {
          const rows = data[key].map((source) => {
            const row: Row = { ...source, userId };
            if (source.id) row.id = ids.get(key)!.get(source.id);
            for (const [field, table] of Object.entries(references)) {
              if (source[field] != null) row[field] = ids.get(table)!.get(source[field]) ?? null;
            }
            if (key === "plants" || key === "photos") row.requestId = null;
            if (key === "photos") row.filename = row.id + "-full.webp";
            if (key === "schedules") row.revision = crypto.randomUUID();
            if (key === "careLog") row.appliedRevision = null;
            return row;
          });
          for (let i = 0; i < rows.length; i += 300)
            await tx.insert(TABLES[key]).values(rows.slice(i, i + 300) as never[]);
        }
        committing = true;
        return true;
      },
      { isolationLevel: "serializable" },
    );
    if (applied !== true) {
      const failures = await cleanup(staged);
      return err(applied + (failures ? " Some staged files need operator cleanup." : ""));
    }
  } catch {
    captureError(new Error("Backup restore failed"), { scope: "backup.restore" });
    if (committing) {
      // A lost COMMIT acknowledgement does not prove a rollback. Check the
      // unique replacement settings row before touching any staged images.
      try {
        const marker = ids.get("settings")!.get(data.settings[0].id)!;
        const [saved] = await db.select({ id: settings.id }).from(settings).where(eq(settings.id, marker));
        if (saved)
          return ok({
            warning: "Garden restored. Check storage for leftover files from the previous garden.",
          });
      } catch {
        return err(
          "Could not confirm the restore. Check the garden and storage before retrying. Staged images were retained.",
        );
      }
    }
    const failures = await cleanup(staged);
    return err(
      "Restore failed. The previous garden was kept. Check the database and storage." +
        (failures ? " Some staged files need operator cleanup." : ""),
    );
  }
  const failed = await cleanup(previous);
  return ok({ warning: failed ? `Restored. ${failed} old image files need operator cleanup.` : null });
}

async function cleanup(keys: string[]) {
  let failures = 0;
  for (const key of keys)
    try {
      await storage.delete(key);
    } catch {
      failures++;
    }
  return failures;
}

export async function exportBackup(userId: string) {
  const data = await db.transaction(
    async (tx) => {
      // A per-owner query alone would silently omit conflicting legacy children.
      // Inspect the same snapshot before promising the export is complete.
      if (await hasOwnerConflict(tx, userId)) return null;
      const payload: ImportPayload = { version: 2 };
      for (const key of scoped) {
        const table = TABLES[key];
        payload[key] = await tx.select().from(table).where(eq(table.userId, userId));
      }
      for (const row of [...payload.plants!, ...payload.photos!]) delete row.requestId;
      const used = payload
        .plants!.map((row) => row.speciesId)
        .filter((id): id is string => typeof id === "string");
      payload.species = used.length ? await tx.select().from(species).where(inArray(species.id, used)) : [];
      return payload;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  if (!data)
    return err(
      "Some linked records have conflicting ownership. Ask the operator to check them before exporting.",
    );
  const checked = checkRows(data);
  if (!checked.ok) return checked;
  const zip = new JSZip();
  const json = JSON.stringify(data);
  let length = Buffer.byteLength(json);
  if (length > 12 * MiB) return err("Garden data exceeds the ZIP limit. Use an operator backup.");
  zip.file("plants.json", json);
  for (const row of checked.data.photos)
    for (const size of sizes) {
      const key = photoKey(row, size);
      const image = await storage.get(key);
      if (!image) return err(`A ${size} image is missing. Repair storage before exporting.`);
      length += image.length;
      if (length > maxBackup) return err("Garden exceeds 100 MB. Use an operator backup.");
      zip.file("images/" + key, image);
    }
  const bytes = await zip.generateAsync({ type: "nodebuffer" });
  const verified = await validateArchive(bytes, userId);
  return verified.ok ? ok(bytes) : err(verified.error);
}
