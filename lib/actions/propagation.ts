"use server";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { plants, species as speciesTable } from "@/db/schema";
import { ok, err } from "@/lib/result";
import { createPlant } from "./plants";

const STAGES = ["rooting", "potted", "established"] as const;
type Stage = (typeof STAGES)[number];

/** Spawn a cutting from a parent plant: a new plant at the "rooting" stage,
 *  linked to its parent and inheriting the parent's species (so it gets a care
 *  profile). */
export async function propagateFrom(parentId: string, requestId?: string) {
  const userId = await requireUserId();
  const [parent] = await unscopedDb
    .select({
      id: plants.id,
      nickname: plants.nickname,
      speciesId: plants.speciesId,
    })
    .from(plants)
    .where(and(eq(plants.id, parentId), eq(plants.userId, userId), isNull(plants.archivedAt)))
    .limit(1);
  if (!parent) return err("Plant not found.");

  let canonicalName: string | null = null;
  if (parent.speciesId) {
    const [sp] = await unscopedDb
      .select({ canonicalName: speciesTable.canonicalName })
      .from(speciesTable)
      .where(eq(speciesTable.id, parent.speciesId))
      .limit(1);
    canonicalName = sp?.canonicalName ?? null;
  }

  const result = await createPlant({
    requestId,
    nickname: `${parent.nickname.slice(0, 292)} cutting`,
    canonicalName,
    acquisitionSource: "propagated",
    acquisitionDate: Date.now(),
    parentPlantId: parentId,
    propagationStage: "rooting",
  });
  if (!result.ok) return result;
  revalidatePath(`/plants/${parentId}`);
  revalidatePath("/plants");
  return result;
}

/** Advance a cutting to the next stage; from "established" it graduates
 *  (stage → null) and becomes a normal plant. */
export async function advancePropagation(plantId: string, expected: Stage) {
  const userId = await requireUserId();
  const index = STAGES.indexOf(expected);
  if (index < 0) return err("Choose the current propagation stage.");
  const stage = STAGES[index + 1] ?? null;
  const [row] = await unscopedDb
    .update(plants)
    .set({ propagationStage: stage, updatedAt: Date.now() })
    .where(
      and(
        eq(plants.id, plantId),
        eq(plants.userId, userId),
        isNull(plants.archivedAt),
        eq(plants.propagationStage, expected),
      ),
    )
    .returning({ parent: plants.parentPlantId });
  if (!row) return err("This cutting changed. Refresh before advancing it again.");
  revalidatePath(`/plants/${plantId}`);
  if (row.parent) revalidatePath(`/plants/${row.parent}`);
  revalidatePath("/plants");
  return ok(stage);
}
