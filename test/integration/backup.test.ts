import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import JSZip from "jszip";
import sharp from "sharp";
import { user } from "@/db/auth-schema";
import { notes, photos, plants, rooms, schedules, settings, species, wishlist } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { exportBackup, inspectBackup, restoreBackup } from "@/lib/backup";
import { POST } from "@/app/api/import/route";

const a = crypto.randomUUID(),
  b = crypto.randomUUID(),
  sp = crypto.randomUUID(),
  freshName = crypto.randomUUID();
vi.mock("@/lib/tenant", () => ({ getOptionalUserId: async () => b }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.runIf(process.env.TEST_DATABASE_URL)("garden ZIP", () => {
  const plantId = crypto.randomUUID(),
    photoId = crypto.randomUUID();
  let zip: Buffer;
  let image: Buffer;
  const rows = (id: string) => db.select().from(plants).where(eq(plants.userId, id));
  beforeAll(async () => {
    await db.insert(user).values([a, b].map((id) => ({ id, name: "Fixture", email: id + "@example.test" })));
    await db.insert(settings).values([a, b].map((id) => ({ id, userId: id, aiEnabled: false })));
    const [room] = await db.insert(rooms).values({ userId: a, name: "Room" }).returning();
    await db.insert(species).values({ id: sp, canonicalName: sp, waterFreqDays: 7 });
    await db.insert(plants).values({
      id: plantId,
      userId: a,
      nickname: "Elm",
      heroPhotoId: photoId,
      roomId: room.id,
      speciesId: sp,
      createdAt: 123,
    });
    await db.insert(photos).values({
      userId: a,
      id: photoId,
      plantId,
      filename: photoId + "-full.webp",
      width: 32,
      height: 32,
      takenAt: 456,
    });
    await db.insert(notes).values({ userId: a, plantId, photoId, body: "Spring", occurredAt: 789 });
    await db
      .insert(schedules)
      .values({ userId: a, plantId, intervalDays: 7, taskType: "water", nextDueAt: 910 });
    await db.insert(wishlist).values({ userId: a, canonicalName: "Fern" });
    image = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#258740" } })
      .webp()
      .toBuffer();
    for (const size of ["thumb", "card", "full"])
      await storage.put(plantId + "/" + photoId + "-" + size + ".webp", image, "image/webp");
    const result = await exportBackup(a);
    if (!result.ok) throw Error(result.error);
    zip = result.data;
  });
  afterAll(async () => {
    await db.delete(user).where(inArray(user.id, [a, b]));
    await db.delete(species).where(inArray(species.canonicalName, [sp, freshName]));
  });
  async function inspect(bytes = zip) {
    const result = await inspectBackup(bytes, b);
    if (!result.ok) throw Error(result.error);
    return result.data;
  }
  it("only previews on file selection and rejects confirmation from another account", async () => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(zip)], "garden.zip"));
    const submit = () =>
      POST(
        new Request("http://localhost/api/import", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin" },
          body: form,
        }),
      );
    const response = await submit();
    expect((await response.json()).data.counts.wishlist).toBe(1);
    form.set("action", "replace");
    form.set("confirmation", "wrong");
    expect((await submit()).status).toBe(409);
    expect(await rows(b)).toHaveLength(0);
  });
  it("rejects malformed, incomplete, mixed-owner and dangling backups without changing the destination", async () => {
    expect((await inspectBackup(Buffer.from("bad"), b)).ok).toBe(false);
    for (const change of ["missing", "reference", "owner", "image", "type", "version"]) {
      const copy = await JSZip.loadAsync(zip);
      const data = JSON.parse(await copy.file("plants.json")!.async("string"));
      if (change === "missing") delete data.wishlist;
      if (change === "reference") data.plants[0].roomId = "missing";
      if (change === "owner") data.notes[0].userId = b;
      if (change === "image") copy.remove("images/" + plantId + "/" + photoId + "-thumb.webp");
      if (change === "type") data.schedules[0].intervalDays = "seven";
      if (change === "version") data.version = 44;
      copy.file("plants.json", JSON.stringify(data));
      expect((await inspectBackup(await copy.generateAsync({ type: "nodebuffer" }), b)).ok, change).toBe(
        false,
      );
    }
    expect(await rows(b)).toHaveLength(0);
  });
  it("detects checksum failures even when the damaged text is still valid JSON", async () => {
    const damaged = Buffer.from(zip);
    const at = damaged.indexOf('"Elm"');
    expect(at).toBeGreaterThan(0);
    damaged.write('"Fir"', at, "ascii");
    expect((await inspectBackup(damaged, b)).ok).toBe(false);
    expect(await rows(b)).toHaveLength(0);
  });
  it("rejects duplicate and ambiguous archive entries before picking a manifest", async () => {
    const copy = await JSZip.loadAsync(zip);
    copy.file("second.json", await copy.file("plants.json")!.async("string"));
    const duplicate = await copy.generateAsync({ type: "nodebuffer" });
    const first = duplicate.indexOf("second.json");
    const last = duplicate.lastIndexOf("second.json");
    expect(last).toBeGreaterThan(first);
    duplicate.write("plants.json", first, "ascii");
    duplicate.write("plants.json", last, "ascii");
    expect((await inspectBackup(duplicate, b)).ok).toBe(false);
    const ambiguous = Buffer.from(zip);
    ambiguous.write("second.json", ambiguous.lastIndexOf("plants.json"), "ascii");
    expect((await inspectBackup(ambiguous, b)).ok).toBe(false);
    expect(await rows(b)).toHaveLength(0);
  });
  it("can still read a compressed backup with a data descriptor and an archive comment", async () => {
    const compressed = await (
      await JSZip.loadAsync(zip)
    ).generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      streamFiles: true,
      comment: "Garden backup",
    });
    const checked = await inspect(compressed);
    expect(checked.summary.counts.plants).toBe(1);
    expect(checked.images.get(plantId + "/" + photoId + "-full.webp")).toEqual(image);
  });
  it("checks nested care data, schedule identities, settings, cycles and data completeness in preview", async () => {
    for (const change of [
      "issues",
      "profile",
      "duplicate",
      "hours",
      "incomplete",
      "cycle",
      "filename",
      "coordinates",
      "health",
      "partial-image",
      "schedule-date",
      "catalog",
      "wrong-size",
    ]) {
      const copy = await JSZip.loadAsync(zip);
      const data = JSON.parse(await copy.file("plants.json")!.async("string"));
      if (change === "issues") data.species[0].commonIssues = [{ issue: {}, cause: "shade", fix: "light" }];
      if (change === "profile") data.species[0].careProfile = "not a profile";
      if (change === "catalog")
        data.species.push({ ...data.species[0], id: "unused", canonicalName: "Unreferenced" });
      if (change === "duplicate") data.schedules.push({ ...data.schedules[0], id: "other" });
      if (change === "hours") data.settings[0].digestAt = "27:60";
      if (change === "coordinates") data.settings[0].homeLon = 15;
      if (change === "health") data.plants[0].healthScore = 102;
      if (change === "incomplete") delete data.settings[0].aiEnabled;
      if (change === "cycle") {
        data.plants[0].parentPlantId = "second";
        data.plants.push({ ...data.plants[0], id: "second", parentPlantId: plantId, heroPhotoId: null });
      }
      if (change === "filename") data.photos[0].filename = "../elsewhere.webp";
      if (change === "partial-image")
        copy.file("images/" + plantId + "/" + photoId + "-thumb.webp", image.subarray(0, 25));
      if (change === "wrong-size") data.photos[0].sizeBytes = image.length + 1;
      if (change === "schedule-date") data.schedules[0].nextDueAt = Number.MAX_SAFE_INTEGER;
      copy.file("plants.json", JSON.stringify(data));
      expect((await inspectBackup(await copy.generateAsync({ type: "nodebuffer" }), b)).ok, change).toBe(
        false,
      );
    }
    expect(await rows(b)).toHaveLength(0);
  });

  it("resolves a new species before restoring dependent plants and leaves shared records unchanged", async () => {
    const copy = await JSZip.loadAsync(zip);
    const data = JSON.parse(await copy.file("plants.json")!.async("string"));
    data.species[0].canonicalName = freshName;
    copy.file("plants.json", JSON.stringify(data));
    const state = await inspect(await copy.generateAsync({ type: "nodebuffer" }));
    expect((await restoreBackup(state, b)).ok).toBe(true);
    const [fresh] = await db.select().from(species).where(eq(species.canonicalName, freshName));
    expect(fresh.id).not.toBe(sp);
    expect((await rows(b))[0].speciesId).toBe(fresh.id);
    expect((await rows(a))[0].speciesId).toBe(sp);
  });

  it("refuses a misleading partial export when a linked schedule has no verified owner", async () => {
    const [unresolved] = await db
      .insert(schedules)
      .values({ userId: null, plantId, taskType: "repot", intervalDays: 120, nextDueAt: 123 })
      .returning();
    try {
      const result = await exportBackup(a);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/ownership/i);
      expect(await db.select().from(schedules).where(eq(schedules.id, unresolved.id))).toEqual([unresolved]);
      expect((await exportBackup(b)).ok).toBe(true);
    } finally {
      await db.delete(schedules).where(eq(schedules.id, unresolved.id));
    }
  });

  it("does not cascade a replacement into a conflicting legacy owner", async () => {
    const [dest] = await rows(b);
    const [conflict] = await db
      .insert(schedules)
      .values({ userId: a, plantId: dest.id, taskType: "repot", intervalDays: 100, nextDueAt: 123 })
      .returning();
    try {
      const result = await restoreBackup(await inspect(), b);
      expect(result.ok).toBe(false);
      expect(await db.select().from(schedules).where(eq(schedules.id, conflict.id))).toEqual([conflict]);
      expect(await rows(b)).toEqual([dest]);
    } finally {
      await db.delete(schedules).where(eq(schedules.id, conflict.id));
    }
  });

  it("restores twice with exact image bytes, timestamps and linked rows, without changing the source", async () => {
    const before = await rows(a);
    for (const i of [1, 2]) {
      expect((await restoreBackup(await inspect(), b)).ok, i.toString()).toBe(true);
      const dest = await rows(b);
      expect(dest).toHaveLength(1);
      const [plant] = dest;
      expect(plant).toMatchObject({ nickname: "Elm", createdAt: 123, speciesId: sp });
      const [photo] = await db.select().from(photos).where(eq(photos.userId, b));
      expect(photo).toMatchObject({ plantId: plant.id, id: plant.heroPhotoId, takenAt: 456 });
      for (const size of ["thumb", "card", "full"])
        expect(await storage.get(plant.id + "/" + photo.id + "-" + size + ".webp")).toEqual(image);
      expect(await db.select().from(notes).where(eq(notes.userId, b))).toMatchObject([
        { photoId: photo.id, occurredAt: 789 },
      ]);
      expect(await db.select().from(wishlist).where(eq(wishlist.userId, b))).toMatchObject([
        { canonicalName: "Fern" },
      ]);
      expect(await db.select().from(schedules).where(eq(schedules.userId, b))).toMatchObject([
        { plantId: plant.id, nextDueAt: 910 },
      ]);
      expect(await rows(a)).toEqual(before);
    }
  });
  it("rechecks the whole garden after staging images and keeps a concurrent note edit", async () => {
    const review = await inspect();
    const before = await rows(b);
    const [note] = await db.select().from(notes).where(eq(notes.userId, b));
    const original = storage.put.bind(storage);
    const spy = vi.spyOn(storage, "put").mockImplementationOnce(async (...args) => {
      await original(...args);
      await db.update(notes).set({ body: "New after review" }).where(eq(notes.id, note.id));
    });
    try {
      const restored = await restoreBackup(review, b);
      expect(restored.ok).toBe(false);
      if (!restored.ok) expect(restored.error).toMatch(/garden changed/i);
      expect(await rows(b)).toEqual(before);
      const [saved] = await db.select().from(notes).where(eq(notes.id, note.id));
      expect(saved.body).toBe("New after review");
      expect(spy).toHaveBeenCalledTimes(3);
      for (const [key] of spy.mock.calls) expect(await storage.get(key)).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps existing data and cleans staging on a partial storage failure", async () => {
    const before = await rows(b);
    const original = storage.put.bind(storage);
    const spy = vi
      .spyOn(storage, "put")
      .mockImplementationOnce(original)
      .mockRejectedValueOnce(Error("storage unavailable"));
    try {
      expect((await restoreBackup(await inspect(), b)).ok).toBe(false);
      expect(await storage.get(spy.mock.calls[0][0])).toBe(null);
      expect(await rows(b)).toEqual(before);
      expect((await exportBackup(b)).ok).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
  it("keeps the current wishlist for a complete legacy backup and refuses partial exports", async () => {
    const copy = await JSZip.loadAsync(zip);
    const data = JSON.parse(await copy.file("plants.json")!.async("string"));
    delete data.version;
    delete data.wishlist;
    delete data.schedules[0].revision;
    copy.file("plants.json", JSON.stringify(data));
    const legacy = await inspect(await copy.generateAsync({ type: "nodebuffer" }));
    expect(legacy.summary.missing).toEqual(["wishlist"]);
    const before = await db.select().from(wishlist).where(eq(wishlist.userId, b));
    expect((await restoreBackup(legacy, b)).ok).toBe(true);
    expect(await db.select().from(wishlist).where(eq(wishlist.userId, b))).toEqual(before);
    await storage.delete(plantId + "/" + photoId + "-card.webp");
    expect((await exportBackup(a)).ok).toBe(false);
  });
});
