import "server-only";
import { z } from "zod";
import { captureError } from "@/lib/logger";
import { ok, err, type Result } from "@/lib/result";
import { eq, and, isNull } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { photos, plants, rooms, schedules, wishlist, species as speciesTable } from "@/db/schema";
import { processAndStore, deletePlantImages } from "@/lib/images";
import { refreshCare } from "@/lib/care";
import { gardenDueAt } from "@/lib/civil-day";
import { intervalBounds } from "@/lib/intervals";
import { buildInitialSchedules } from "@/lib/schedule";
import { generateCareProfile } from "@/lib/ai/callSites";
import type { CareProfile } from "@/lib/ai/schemas";
import { aiAvailability } from "@/lib/ai/availability";

export async function ensureSpecies(
  userId: string,
  canonicalName: string,
  fallbackCommonName?: string | null,
) {
  // species is GLOBAL (no userId) — reads/writes stay unscoped.
  const existing = await unscopedDb
    .select()
    .from(speciesTable)
    .where(eq(speciesTable.canonicalName, canonicalName))
    .limit(1);
  if (existing[0]) return existing[0];
  let care: CareProfile | null = null;
  let generatedBy: string | null = null;
  if ((await aiAvailability(userId)) === "ready") {
    try {
      care = await generateCareProfile({
        canonicalName,
        onGenerated: (model) => {
          generatedBy = model;
        },
      });
    } catch {
      // A provider outage must not block manual care.
    }
  }

  const [inserted] = await unscopedDb
    .insert(speciesTable)
    .values({
      canonicalName,
      commonName: care?.common_name ?? fallbackCommonName ?? undefined,
      family: care?.family,
      careProfile: care ?? null,
      waterFreqDays: care?.water_freq_days,
      fertilizeFreqDays: care?.fertilize_freq_days,
      repotFreqDays: care?.repot_freq_days,
      pruneFreqDays: care?.prune_freq_days,
      mistFreqDays: care?.mist_freq_days,
      rotateFreqDays: care?.rotate_freq_days,
      lightRequirement: care?.light_requirement,
      soilPreference: care?.soil_preference,
      toxicity: care?.toxicity,
      commonIssues: care?.common_issues,
      generatedBy: generatedBy ?? undefined,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted) return inserted;
  const [winner] = await unscopedDb
    .select()
    .from(speciesTable)
    .where(eq(speciesTable.canonicalName, canonicalName));
  return winner;
}

const nullableText = z.string().trim().max(500).nullable();
export const plantFields = z
  .strictObject({
    nickname: z.string().trim().min(1).max(300),
    emoji: z.string().trim().max(32).nullable(),
    canonicalName: nullableText,
    roomId: z.string().trim().min(1).nullable(),
    potType: nullableText,
    potDiameterCm: z.number().positive().max(10000).nullable(),
    soilMix: nullableText,
    lightCondition: nullableText,
    placement: z.enum(["indoor", "outdoor"]).nullable(),
    acquisitionSource: z.enum(["bought", "gifted", "propagated", "found", "other"]).nullable(),
    acquisitionDate: z.int().nullable(),
    notes: z.string().max(50000).nullable(),
  })
  .partial();
const createFields = plantFields.extend({
  // Absent uses the stored profile. Null is an explicit opt-out.
  watering: z
    .strictObject({
      day: z.string(),
      intervalDays: z.int().min(intervalBounds.water[0]).max(intervalBounds.water[1]),
    })
    .nullish(),
  requestId: z.uuid().optional(),
  nickname: z.string().trim().min(1).max(300),
  commonName: nullableText.optional(),
  parentPlantId: z.string().trim().min(1).nullish(),
  propagationStage: z.enum(["rooting", "potted", "established"]).nullish(),
  healthScore: z.int().min(0).max(100).nullish(),
  imageFile: z
    .strictObject({
      buffer: z.instanceof(Buffer),
      mimeType: z.string(),
      requestId: z.uuid().optional(),
    })
    .optional(),
});
export type CreatePlantInput = z.input<typeof createFields>;
export type PlantPatch = z.input<typeof plantFields>;
// A browser can lose a successful response, edit the still-open form and
// retry. Recover only the original draft. Never overwrite a later edit or
// report an old success as confirmation of the new values.
type Receipt = Pick<
  CreatePlantInput,
  | "nickname"
  | "requestId"
  | "roomId"
  | "canonicalName"
  | "parentPlantId"
  | "emoji"
  | "acquisitionSource"
  | "watering"
>;
export async function findPlantReceipt(
  userId: string,
  input: Receipt,
  hasPhoto: boolean,
  photoRequestId?: string,
) {
  if (!input.requestId) return;
  const [saved] = await unscopedDb
    .select({ plant: plants, species: speciesTable.canonicalName, cover: photos.requestId, water: schedules })
    .from(plants)
    .leftJoin(speciesTable, eq(speciesTable.id, plants.speciesId))
    .leftJoin(
      photos,
      and(eq(photos.id, plants.heroPhotoId), eq(photos.plantId, plants.id), eq(photos.userId, userId)),
    )
    .leftJoin(
      schedules,
      and(eq(schedules.plantId, plants.id), eq(schedules.userId, userId), eq(schedules.taskType, "water")),
    )
    .where(and(eq(plants.userId, userId), eq(plants.requestId, input.requestId)));
  if (!saved) return;
  const { plant, water } = saved;
  const expected = input.watering;
  if (
    plant.archivedAt !== null ||
    plant.parentPlantId !== (input.parentPlantId ?? null) ||
    plant.nickname !== input.nickname ||
    plant.roomId !== (input.roomId ?? null) ||
    plant.emoji !== (input.emoji ?? null) ||
    (input.canonicalName !== undefined && input.canonicalName !== saved.species) ||
    (input.acquisitionSource !== undefined && input.acquisitionSource !== plant.acquisitionSource) ||
    hasPhoto !== !!plant.heroPhotoId ||
    (photoRequestId !== undefined && photoRequestId !== saved.cover) ||
    (expected === null && water !== null) ||
    (expected &&
      (!water?.enabled ||
        water.intervalDays !== expected.intervalDays ||
        water.nextDueAt !== gardenDueAt(expected.day)))
  )
    return err(
      "This draft was already saved with different details. Check Garden before adding another plant.",
    );
  refreshCare(plant.id);
  return ok(plant.id);
}

export async function ownsRoom(userId: string, roomId: string) {
  const [row] = await unscopedDb
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(eq(rooms.id, roomId), eq(rooms.userId, userId)));
  return !!row;
}

// Promotion is a server-only parameter. Claim the wishlist row and insert its
// replacement in the same transaction, after all slow provider work.
export async function insertPlant(
  userId: string,
  raw: CreatePlantInput,
  wishId?: string,
): Promise<Result<string>> {
  const parsed = createFields.safeParse(raw);
  if (!parsed.success) return err("Check the nickname, photo and other plant details.");
  const input = parsed.data;
  const requestId = input.requestId;
  const previous = () => findPlantReceipt(userId, input, !!input.imageFile, input.imageFile?.requestId);
  const saved = await previous();
  // Promotion retries whose wish is already gone are resolved by
  // promoteToGarden. A receipt while the wish still exists belongs to a
  // different draft and must never consume the active entry.
  const reusedWish = "This draft was already used. Reopen this wish and try again.";
  if (saved) return wishId ? err(reusedWish) : saved;
  const firstWater = input.watering ? gardenDueAt(input.watering.day) : undefined;
  if (firstWater === null) return err("Choose a valid date for the first watering.");
  if (input.roomId && !(await ownsRoom(userId, input.roomId)))
    return err("Choose one of your own rooms or Unassigned.");
  if (input.parentPlantId) {
    const [own] = await unscopedDb
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, input.parentPlantId), eq(plants.userId, userId), isNull(plants.archivedAt)));
    if (!own) return err("Parent plant not found.");
  }
  if (input.imageFile && (!input.imageFile.buffer.length || input.imageFile.buffer.length > 10 * 1024 * 1024))
    return err("Choose a photo up to 10 MB.");
  const id = crypto.randomUUID();
  const proc = input.imageFile
    ? await processAndStore({ plantId: id, input: input.imageFile.buffer }).catch(() => null)
    : null;
  if (input.imageFile && !proc)
    return err("Could not save this photo. Check the file and storage, then retry.");
  try {
    const species = input.canonicalName
      ? await ensureSpecies(userId, input.canonicalName, input.commonName)
      : undefined;
    const inserted = await unscopedDb.transaction(async (tx) => {
      if (input.roomId) {
        const [room] = await tx
          .select({ id: rooms.id })
          .from(rooms)
          .where(and(eq(rooms.id, input.roomId), eq(rooms.userId, userId)))
          .for("share");
        if (!room) return err("The room changed. Choose a room or Unassigned.");
      }
      if (input.parentPlantId) {
        const [parent] = await tx
          .select({ id: plants.id })
          .from(plants)
          .where(
            and(eq(plants.id, input.parentPlantId), eq(plants.userId, userId), isNull(plants.archivedAt)),
          )
          .for("share");
        if (!parent) return err("The parent plant was removed or archived.");
      }
      const wishTarget = wishId ? and(eq(wishlist.id, wishId), eq(wishlist.userId, userId)) : undefined;
      if (wishTarget) {
        const [wish] = await tx.select({ id: wishlist.id }).from(wishlist).where(wishTarget).for("update");
        if (!wish) return err("This wishlist entry has already changed. Refresh and check your garden.");
      }
      const [row] = await tx
        .insert(plants)
        .values({
          userId,
          requestId,
          nickname: input.nickname.trim(),
          emoji: input.emoji ?? undefined,
          speciesId: species?.id,
          id,
          roomId: input.roomId ?? undefined,
          placement: input.placement ?? undefined,
          potType: input.potType ?? undefined,
          potDiameterCm: input.potDiameterCm ?? undefined,
          soilMix: input.soilMix ?? undefined,
          lightCondition: input.lightCondition ?? undefined,
          acquisitionSource: input.acquisitionSource,
          acquisitionDate: input.acquisitionDate ?? undefined,
          parentPlantId: input.parentPlantId ?? undefined,
          propagationStage: input.propagationStage ?? undefined,
          healthScore: input.healthScore ?? undefined,
          notes: input.notes ?? undefined,
        })
        .onConflictDoNothing({ target: [plants.userId, plants.requestId] })
        .returning();
      if (!row) return wishTarget ? err(reusedWish) : null;
      if (wishTarget) await tx.delete(wishlist).where(wishTarget);

      if (proc) {
        const [photo] = await tx
          .insert(photos)
          .values({
            id: proc.id,
            requestId: input.imageFile?.requestId,
            userId,
            plantId: row.id,
            filename: `${proc.id}-full.webp`,
            width: proc.width,
            height: proc.height,
            blurhash: proc.blurhash,
            sizeBytes: proc.sizeBytes,
            takenAt: Date.now(),
          })
          .returning();
        if (photo)
          await tx
            .update(plants)
            .set({ heroPhotoId: photo.id, updatedAt: Date.now() })
            .where(and(eq(plants.id, row.id), eq(plants.userId, userId)));
      }

      // The first watering shares the plant’s transaction. A chosen
      // interval replaces only the profile's water row.
      if (species || input.watering) {
        await buildInitialSchedules({
          db: tx,
          userId,
          plantId: row.id,
          firstWater,
          freq: {
            water: input.watering === undefined ? species?.waterFreqDays : input.watering?.intervalDays,
            fertilize: species?.fertilizeFreqDays,
            repot: species?.repotFreqDays,
            prune: species?.pruneFreqDays,
            mist: species?.mistFreqDays,
            rotate: species?.rotateFreqDays,
          },
        });
      }

      return ok(id);
    });
    if (!inserted || !inserted.ok) {
      if (proc) await deletePlantImages(id);
      return inserted ?? (await previous()) ?? err("Check your garden and retry.");
    }
  } catch (error) {
    captureError(new Error("Could not save the plant"), { scope: "plants.insert" });
    // An interrupted COMMIT can leave an uncertain outcome. Never remove
    // image bytes that a successfully committed plant still references.
    if (proc) {
      try {
        const [stored] = await unscopedDb
          .select({ id: plants.id })
          .from(plants)
          .where(and(eq(plants.id, id), eq(plants.userId, userId)));
        if (!stored) await deletePlantImages(id);
      } catch {
        captureError(new Error("Photo cleanup requires review"), { scope: "plants.cleanup" });
      }
    }
    throw error;
  }
  refreshCare(id);
  return ok(id);
}
