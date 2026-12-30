import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  parseImportPayload,
  safeImageDestPath,
  importPayloadSchema,
} from "@/lib/backup";

describe("parseImportPayload", () => {
  it("accepts an empty object", () => {
    const res = parseImportPayload("{}");
    expect(res.ok).toBe(true);
  });

  it("accepts a valid payload with known table arrays", () => {
    const raw = JSON.stringify({
      rooms: [{ id: "r1", name: "Living room" }],
      plants: [{ id: "p1", nickname: "Monty" }],
      settings: [{ id: "singleton" }],
    });
    const res = parseImportPayload(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.payload.rooms).toHaveLength(1);
      expect(res.payload.plants?.[0]).toMatchObject({ id: "p1" });
    }
  });

  it("rejects non-JSON input", () => {
    const res = parseImportPayload("not json {{{");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/not valid JSON/i);
  });

  it("rejects a top-level array", () => {
    const res = parseImportPayload("[]");
    expect(res.ok).toBe(false);
  });

  it("rejects a top-level primitive", () => {
    expect(parseImportPayload("42").ok).toBe(false);
    expect(parseImportPayload('"hi"').ok).toBe(false);
    expect(parseImportPayload("null").ok).toBe(false);
  });

  it("rejects unknown top-level keys", () => {
    const res = parseImportPayload(JSON.stringify({ evil: [{ a: 1 }] }));
    expect(res.ok).toBe(false);
  });

  it("rejects a known table that is not an array", () => {
    const res = parseImportPayload(JSON.stringify({ rooms: { id: "r1" } }));
    expect(res.ok).toBe(false);
  });

  it("rejects a table whose rows are not objects", () => {
    const res = parseImportPayload(JSON.stringify({ rooms: [1, 2, 3] }));
    expect(res.ok).toBe(false);
  });

  it("schema is exported and usable directly", () => {
    expect(importPayloadSchema.safeParse({}).success).toBe(true);
    expect(importPayloadSchema.safeParse({ nope: [] }).success).toBe(false);
  });
});

describe("safeImageDestPath (zip-slip containment)", () => {
  const IMAGES_DIR = path.resolve("/srv/app/data/images");

  it("accepts a normal images/<uuid>/file.webp entry", () => {
    const dest = safeImageDestPath(
      "images/3f2504e0-4f89-41d3-9a0c-0305e82c3301/hero.webp",
      IMAGES_DIR,
    );
    expect(dest).not.toBeNull();
    expect(dest).toBe(
      path.join(IMAGES_DIR, "3f2504e0-4f89-41d3-9a0c-0305e82c3301", "hero.webp"),
    );
  });

  it("accepts a nested file under images/", () => {
    const dest = safeImageDestPath("images/pid/sub/file.webp", IMAGES_DIR);
    expect(dest).toBe(path.join(IMAGES_DIR, "pid", "sub", "file.webp"));
  });

  it("rejects entries not under images/", () => {
    expect(safeImageDestPath("plants.json", IMAGES_DIR)).toBeNull();
    expect(safeImageDestPath("other/file.webp", IMAGES_DIR)).toBeNull();
  });

  it("rejects '..' traversal segments", () => {
    expect(safeImageDestPath("images/../etc/passwd", IMAGES_DIR)).toBeNull();
    expect(safeImageDestPath("images/pid/../../../etc/passwd", IMAGES_DIR)).toBeNull();
    expect(safeImageDestPath("images/..", IMAGES_DIR)).toBeNull();
  });

  it("rejects backslash traversal segments", () => {
    expect(safeImageDestPath("images/..\\..\\secret", IMAGES_DIR)).toBeNull();
  });

  it("rejects absolute paths smuggled after the prefix", () => {
    expect(safeImageDestPath("images//etc/passwd", IMAGES_DIR)).toBeNull();
    expect(safeImageDestPath("images/C:\\Windows\\system32", IMAGES_DIR)).toBeNull();
  });

  it("rejects an empty entry / bare prefix", () => {
    expect(safeImageDestPath("images/", IMAGES_DIR)).toBeNull();
    expect(safeImageDestPath("images", IMAGES_DIR)).toBeNull();
  });

  it("never resolves outside the images dir", () => {
    const candidates = [
      "images/../../root/.ssh/authorized_keys",
      "images/a/../../b",
      "images/./../../x",
    ];
    for (const c of candidates) {
      const dest = safeImageDestPath(c, IMAGES_DIR);
      if (dest !== null) {
        expect(dest.startsWith(IMAGES_DIR + path.sep)).toBe(true);
      }
    }
  });
});
