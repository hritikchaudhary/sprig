import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { revalidatePath } from "next/cache";
import { eq, inArray } from "drizzle-orm";
import { user } from "@/db/auth-schema";
import { getPlantPhotoDataUrls } from "@/lib/ai/plantPhotos";
import { photos, plants, providerCredentials, settings, species } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { createPlantFromAnalysis } from "@/lib/actions/identify";
import { savePlantEdit, updatePlant } from "@/lib/actions/plants";
import { addPhoto, deletePhoto, setHeroPhoto } from "@/lib/actions/photos";

const owner = crypto.randomUUID(),
  other = crypto.randomUUID();
vi.mock("@/lib/tenant", () => ({ requireUserId: async () => owner }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.runIf(process.env.TEST_DATABASE_URL)("photo upload", () => {
  const plantId = crypto.randomUUID(),
    foreign = crypto.randomUUID(),
    otherPlant = crypto.randomUUID();
  let file: File;
  const gardenPhotos = () => db.select().from(photos).where(eq(photos.plantId, plantId));
  const cover = async () => (await db.select().from(plants).where(eq(plants.id, plantId)))[0].heroPhotoId;
  beforeAll(async () => {
    await db
      .insert(user)
      .values([owner, other].map((id) => ({ id, name: "Fixture", email: id + "@example.test" })));
    await db.insert(plants).values([
      { id: plantId, userId: owner, nickname: "Elm" },
      { id: foreign, userId: other, nickname: "Fir" },
      { id: otherPlant, userId: owner, nickname: "Birch" },
    ]);
    const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#537845" } })
      .png()
      .toBuffer();
    file = new File([new Uint8Array(bytes)], "leaf.png", { type: "image/png" });
  });
  afterAll(async () => {
    await db.delete(user).where(inArray(user.id, [owner, other]));
  });

  it("stores nothing for a different owner, a missing plant or an invalid upload ID", async () => {
    const put = vi.spyOn(storage, "put");
    try {
      for (const id of [foreign, crypto.randomUUID(), plantId]) {
        const upload = { plantId: id, file, requestId: id === plantId ? "bad" : crypto.randomUUID() };
        expect((await addPhoto(upload)).ok).toBe(false);
      }
      expect(put).not.toHaveBeenCalled();
    } finally {
      put.mockRestore();
    }
  });
  it("prepares photos only for an enabled, configured owner of both the plant and photo", async () => {
    const photo = { userId: owner, filename: "fixture.webp", width: 32, height: 32, takenAt: Date.now() };
    await db.insert(photos).values([
      { ...photo, plantId: foreign },
      { ...photo, plantId: otherPlant },
    ]);
    const storedWebp = await sharp({
      create: { width: 32, height: 32, channels: 3, background: "#537845" },
    })
      .webp()
      .toBuffer();
    const get = vi.spyOn(storage, "get").mockResolvedValue(storedWebp);
    const context = (id: string) => getPlantPhotoDataUrls(owner, id, { max: 3 });
    try {
      await db.insert(settings).values({ userId: owner, aiEnabled: true });
      expect(await context(otherPlant)).toEqual([]);
      await db.insert(providerCredentials).values({ userId: owner, label: "Fake", provider: "ollama-local" });
      await db.update(settings).set({ aiEnabled: false }).where(eq(settings.userId, owner));
      expect(await context(otherPlant)).toEqual([]);
      await db.update(settings).set({ aiEnabled: true }).where(eq(settings.userId, owner));
      expect(await context(foreign)).toEqual([]);
      expect(get).not.toHaveBeenCalled();
      const urls = await context(otherPlant);
      expect(urls).toHaveLength(1);
      expect(urls[0]).toMatch(/^data:image\/jpeg;base64,/);
      expect(Buffer.from(urls[0].split(",")[1], "base64").subarray(0, 3)).toEqual(
        Buffer.from([0xff, 0xd8, 0xff]),
      );
      expect(get).toHaveBeenCalledTimes(1);
      get.mockResolvedValue(Buffer.from("corrupt stored photo"));
      expect(await context(otherPlant)).toEqual([]);
    } finally {
      get.mockRestore();
    }
  });

  it("commits removal and cleans the other sizes even if one storage delete fails", async () => {
    const id = crypto.randomUUID();
    await db.insert(plants).values({ id, userId: owner, nickname: "Pine" });
    const added = await addPhoto({ plantId: id, file, setHero: true, requestId: crypto.randomUUID() });
    if (!added.ok) throw Error(added.error);
    expect(await storage.list(id + "/")).toHaveLength(3);
    const remove = vi.spyOn(storage, "delete").mockRejectedValueOnce(new Error("storage down"));
    try {
      expect(await deletePhoto(id, added.data)).toMatchObject({
        ok: true,
        data: { warning: expect.stringContaining("Photo removed") },
      });
      expect(remove).toHaveBeenCalledTimes(3);
      expect(await storage.list(id + "/")).toHaveLength(1);
      expect(await db.select().from(photos).where(eq(photos.plantId, id))).toHaveLength(0);
      expect((await db.select().from(plants).where(eq(plants.id, id)))[0].heroPhotoId).toBeNull();
    } finally {
      remove.mockRestore();
    }
  });

  it("saves an edit and its new cover together and protects later changes from a lost reply", async () => {
    const id = crypto.randomUUID();
    await db.insert(plants).values({ id, userId: owner, nickname: "Fig" });
    const read = async () => (await db.select().from(plants).where(eq(plants.id, id)))[0];
    const edit = { nickname: "Window fig" };
    const cover = { file, requestId: crypto.randomUUID() };
    const before = await read();
    const put = vi.spyOn(storage, "put").mockRejectedValue(new Error("Temporary failure"));
    try {
      expect((await updatePlant(foreign, edit, cover)).ok).toBe(false);
      expect(put).not.toHaveBeenCalled();
      expect((await updatePlant(id, edit, cover)).ok).toBe(false);
      expect(await read()).toEqual(before);
    } finally {
      put.mockRestore();
    }
    expect((await updatePlant(id, edit, cover)).ok).toBe(true);
    expect((await read()).heroPhotoId).toBeTruthy();
    expect((await read()).nickname).toBe("Window fig");
    expect((await updatePlant(id, { nickname: "Moved fig" })).ok).toBe(true);
    const saved = await read();
    expect((await updatePlant(id, edit, cover)).ok).toBe(true);
    expect(await read()).toEqual(saved);
    expect(await db.select().from(photos).where(eq(photos.plantId, id))).toHaveLength(1);
    expect(await storage.list(id + "/")).toHaveLength(3);
  });

  it("recognizes the same cover on retry and refuses a different file selection for an existing draft", async () => {
    const draft = {
      nickname: "Aster",
      requestId: crypto.randomUUID(),
      file,
      photoRequestId: crypto.randomUUID(),
    };
    const first = await createPlantFromAnalysis(draft);
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("Missing plant");
    expect(await createPlantFromAnalysis(draft)).toEqual(first);
    expect(await createPlantFromAnalysis({ ...draft, photoRequestId: crypto.randomUUID() })).toMatchObject({
      ok: false,
    });
    const stored = await db.select().from(photos).where(eq(photos.plantId, first.data));
    expect(stored).toHaveLength(1);
    expect(stored[0].requestId).toBe(draft.photoRequestId);
    expect(await storage.list(first.data + "/")).toHaveLength(3);
  });

  it("does not close an editor whose cover receipt belongs to an earlier draft", async () => {
    const id = crypto.randomUUID();
    await db.insert(plants).values({ id, userId: owner, nickname: "Fern" });
    const upload = { file, requestId: crypto.randomUUID() };
    const edit = { nickname: "Tucked fern", notes: "First draft" };
    expect((await updatePlant(id, edit, upload)).ok).toBe(true);
    const read = () => db.select().from(plants).where(eq(plants.id, id));
    const before = await read();
    expect(revalidatePath).toHaveBeenCalledWith("/plants/" + id);
    vi.mocked(revalidatePath).mockClear();
    const retry = await savePlantEdit(id, { ...edit, notes: "Second draft" }, upload, "photos");
    expect(retry).toMatchObject({ ok: false, error: expect.stringMatching(/already saved/i) });
    const changed = "Unconfirmed draft " + crypto.randomUUID();
    const staleSpecies = await savePlantEdit(id, { ...edit, canonicalName: changed }, upload, "photos");
    expect(staleSpecies).toMatchObject({ ok: false, error: expect.stringMatching(/already saved/i) });
    expect(await db.select().from(species).where(eq(species.canonicalName, changed))).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await read()).toEqual(before);
    expect(await db.select().from(photos).where(eq(photos.plantId, id))).toHaveLength(1);
  });

  it("keeps one photo on simultaneous retries and never re-pins it after a later upload", async () => {
    const upload = { plantId, file, setHero: true, requestId: crypto.randomUUID() };
    const [first, second] = await Promise.all([addPhoto(upload), addPhoto(upload)]);
    if (!first.ok) throw Error(first.error);
    expect(second).toEqual(first);
    expect(await gardenPhotos()).toHaveLength(1);
    expect(await cover()).toBe(first.data);
    expect(await storage.list(plantId + "/")).toHaveLength(3);
    const later = await addPhoto({ ...upload, requestId: crypto.randomUUID() });
    if (!later.ok) throw Error(later.error);
    expect(later.data).not.toBe(first.data);
    const put = vi.spyOn(storage, "put");
    try {
      expect(await addPhoto(upload)).toEqual(first);
      expect(put).not.toHaveBeenCalled();
    } finally {
      put.mockRestore();
    }
    expect(await cover()).toBe(later.data);
    expect(await gardenPhotos()).toHaveLength(2);
    expect((await setHeroPhoto(otherPlant, first.data)).ok).toBe(false);
    expect((await deletePhoto(foreign, first.data)).ok).toBe(false);
    expect(await storage.list(plantId + "/")).toHaveLength(6);
    expect(await cover()).toBe(later.data);
  });
});
