"use server";
import { and, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { aiBlockedReason, unavailable } from "@/lib/ai/availability";
import { ok, err } from "@/lib/result";
import { plants, species as speciesTable } from "@/db/schema";
import { generateCareGuide } from "@/lib/ai/callSites";

/**
 * Generate a step-by-step how-to for a care task on a specific plant, grounded
 * in its species. On-demand (not cached). Gated by the AI-tools toggle.
 */
export async function getCareGuide(plantId: string, taskType: string) {
  const userId = await requireUserId();
  const blocked = await aiBlockedReason(userId);
  if (blocked) return err(blocked);

  if (!["repot", "prune", "propagate", "mist", "fertilize", "clean leaves", "water"].includes(taskType))
    return err("Choose a care task.");
  const [row] = await unscopedDb
    .select({
      canonicalName: speciesTable.canonicalName,
      commonName: speciesTable.commonName,
      nickname: plants.nickname,
    })
    .from(plants)
    .leftJoin(speciesTable, eq(speciesTable.id, plants.speciesId))
    .where(and(eq(plants.id, plantId), eq(plants.userId, userId)))
    .limit(1);
  if (!row) return err("Plant not found.");

  const speciesName = row.commonName || row.canonicalName || row.nickname || "houseplant";
  try {
    const guide = await generateCareGuide({ taskType, speciesName, plantId });
    return ok(guide);
  } catch {
    return err(unavailable);
  }
}
