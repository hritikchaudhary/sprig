"use server";
import { redirect, RedirectType } from "next/navigation";
import { eq, and } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { gardenDueAt } from "@/lib/civil-day";
import { storePhoto } from "@/lib/photo-write";
import { plants, schedules, species } from "@/db/schema";
import { hasOwnerConflict, ownershipError } from "@/lib/garden-ownership";
import { deletePlantImages } from "@/lib/images";
import { type CareInput, recordCare, removeCare, refreshCare } from "@/lib/care";
import { err, ok, type Result } from "@/lib/result";
import {
  ensureSpecies,
  insertPlant,
  ownsRoom,
  plantFields,
  type CreatePlantInput,
  type PlantPatch,
} from "@/lib/plant-write";

export async function createPlant(input: CreatePlantInput) {
  return insertPlant(await requireUserId(), input);
}

type Cover = { file: File; requestId: string };
export async function updatePlant(id: string, patch: PlantPatch, cover?: Cover) {
  return persistPlantEdit(id, patch, cover, "receipt");
}

async function persistPlantEdit(
  id: string,
  patch: PlantPatch,
  cover: Cover | undefined,
  confirmation: "receipt" | "current" | "dialog",
) {
  const userId = await requireUserId();
  const parsed = plantFields.safeParse(patch);
  if (!parsed.success) return err("Check the nickname and other plant details.");
  const target = and(eq(plants.id, id), eq(plants.userId, userId));
  const [existing] = await unscopedDb.select({ id: plants.id }).from(plants).where(target);
  if (!existing) return err("Plant not found.");
  const { canonicalName, ...fields } = parsed.data;
  if (fields.roomId && !(await ownsRoom(userId, fields.roomId)))
    return err("Choose one of your own rooms or Unassigned.");
  async function resolveEdit() {
    const speciesId =
      canonicalName === undefined
        ? undefined
        : canonicalName
          ? (await ensureSpecies(userId, canonicalName)).id
          : null;
    return { ...fields, speciesId };
  }
  if (cover) {
    if (!cover.requestId) return err("Choose the cover photo again.");
    const result = await storePhoto(
      userId,
      { plantId: id, file: cover.file, requestId: cover.requestId, setHero: true },
      resolveEdit,
    );
    if (!result.ok) return result;
    // An idempotent receipt only proves the earlier operation committed.
    // The editor may have changed after the reply was lost. Verify the
    // intended fields and cover before dismissing it.
    if (confirmation !== "receipt") {
      const [current] = await unscopedDb
        .select({ plant: plants, canonicalName: species.canonicalName })
        .from(plants)
        .leftJoin(species, eq(plants.speciesId, species.id))
        .where(target);
      const keys = Object.keys(fields) as Array<keyof typeof fields>;
      if (
        !current ||
        current.plant.heroPhotoId !== result.data ||
        (canonicalName !== undefined && current.canonicalName !== canonicalName) ||
        keys.some((key) => fields[key] !== undefined && current.plant[key] !== fields[key])
      ) {
        return err(
          "The photo was already saved, but these details differ. Use Remove selection to save the new details without uploading it again.",
        );
      }
    }
    // Refreshing on a rejected receipt reloads the standalone editor
    // and discards the unconfirmed draft in the intercepted dialog.
    if (confirmation !== "dialog") refreshCare(id);
    return ok(null);
  }
  // Correcting the label never rewrites a gardener's schedules.
  const [row] = await unscopedDb
    .update(plants)
    .set({ ...(await resolveEdit()), updatedAt: Date.now() })
    .where(target)
    .returning({ id: plants.id });
  if (!row) return err("Plant not found.");
  if (confirmation !== "dialog") refreshCare(id);
  return ok(null);
}

// A dialog closes back to its existing plant entry. A direct edit link
// needs its own destination, returned with the revalidated page.
export async function savePlantEdit(
  id: string,
  patch: PlantPatch & { acquisitionDay?: string | null },
  cover: Cover | undefined,
  tab?: string | null,
) {
  const { acquisitionDay, ...fields } = patch;
  if (acquisitionDay !== undefined) {
    const date = acquisitionDay === null ? null : gardenDueAt(acquisitionDay);
    if (acquisitionDay !== null && date === null) return err("Enter a valid date or clear it.");
    fields.acquisitionDate = date;
  }
  const result = await persistPlantEdit(id, fields, cover, tab === undefined ? "dialog" : "current");
  if (!result.ok || tab === undefined) return result;
  const suffix = tab && ["timeline", "info", "photos", "care"].includes(tab) ? "?tab=" + tab : "";
  redirect("/plants/" + encodeURIComponent(id) + suffix, RedirectType.replace);
}

async function setArchived(id: string, archivedAt: number | null, dialog: boolean) {
  const userId = await requireUserId();
  const result = await unscopedDb.transaction(async (tx) => {
    const target = and(eq(plants.id, id), eq(plants.userId, userId));
    const [row] = await tx.select({ archived: plants.archivedAt }).from(plants).where(target).for("update");
    if (!row) return err("Plant not found.");
    if ((archivedAt === null) === (row.archived === null)) return ok(null);
    const updatedAt = Date.now();
    await tx.update(plants).set({ archivedAt, updatedAt }).where(target);
    // Rotate the revision without changing due or completion dates. A stale
    // toast or notification from before the archive must stay stale on restore.
    await tx
      .update(schedules)
      .set({ updatedAt })
      .where(and(eq(schedules.plantId, id), eq(schedules.userId, userId)));
    return ok(null);
  });
  if (!result.ok) return result;
  if (!dialog) refreshCare(id);
  return ok(null);
}

export async function archivePlant(id: string, dialog = false) {
  return setArchived(id, Date.now(), dialog);
}
export async function restorePlant(id: string, dialog = false) {
  return setArchived(id, null, dialog);
}

export async function deletePlant(id: string, dialog = false): Promise<Result<{ warning: string | null }>> {
  const userId = await requireUserId();
  const result = await unscopedDb.transaction(async (tx) => {
    const target = and(eq(plants.id, id), eq(plants.userId, userId));
    const [row] = await tx.select({ id: plants.id }).from(plants).where(target).for("update");
    if (!row) return err("Plant not found.");
    if (await hasOwnerConflict(tx, userId, { table: "plants", id })) return err(ownershipError);
    await tx
      .update(plants)
      .set({ parentPlantId: null, updatedAt: Date.now() })
      .where(and(eq(plants.parentPlantId, id), eq(plants.userId, userId)));
    await tx.delete(plants).where(target);
    return ok(null);
  });
  if (!result.ok) return result;
  if (!dialog) refreshCare(id);
  try {
    await deletePlantImages(id);
  } catch {
    return ok({ warning: "Plant deleted. Some image files may still need removal from storage." });
  }
  return ok({ warning: null });
}

export async function logCareAction(input: CareInput) {
  const result = await recordCare(await requireUserId(), input);
  if (typeof input?.plantId === "string" && /^[\w-]{1,128}$/.test(input.plantId)) refreshCare(input.plantId);
  return result;
}

export async function undoCare({ plantId, logId }: { plantId: string; logId: string }) {
  const result = await removeCare(await requireUserId(), plantId, logId, true);
  refreshCare(plantId);
  return result;
}

export async function deleteCareLogEntry({ plantId, logId }: { plantId: string; logId: string }) {
  const result = await removeCare(await requireUserId(), plantId, logId, false);
  refreshCare(plantId);
  return result;
}
