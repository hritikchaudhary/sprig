"use server";
import { eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { aiBlockedReason, unavailable } from "@/lib/ai/availability";
import { ok, err } from "@/lib/result";
import { plants, rooms as roomsTable, species as speciesTable } from "@/db/schema";
import { recommendPlants } from "@/lib/ai/callSites";

/**
 * Recommend plants that would thrive in the user's rooms (by light level) and
 * complement their existing collection. Gated by the AI toggle.
 */
export async function getRecommendations() {
  const userId = await requireUserId();
  const blocked = await aiBlockedReason(userId);
  if (blocked) return err(blocked);

  const userRooms = await unscopedDb
    .select({ name: roomsTable.name, lightLevel: roomsTable.lightLevel })
    .from(roomsTable)
    .where(eq(roomsTable.userId, userId));
  const owned = await unscopedDb
    .select({
      canonicalName: speciesTable.canonicalName,
      commonName: speciesTable.commonName,
    })
    .from(plants)
    .leftJoin(speciesTable, eq(speciesTable.id, plants.speciesId))
    .where(eq(plants.userId, userId));

  const roomLines = userRooms.length
    ? userRooms.map((r) => `- ${r.name}${r.lightLevel ? ` (${r.lightLevel} light)` : ""}`).join("\n")
    : "(no rooms set up — assume typical mixed indoor light)";
  const ownedNames =
    Array.from(new Set(owned.map((o) => o.commonName || o.canonicalName).filter(Boolean))).join(", ") ||
    "(none yet)";

  const context = `Rooms:\n${roomLines}\n\nAlready owns: ${ownedNames}\n\nRecommend up to 6 houseplants that would thrive in these rooms and complement the collection. Do not recommend plants they already own.`;

  try {
    const res = await recommendPlants({ context });
    return ok(res.recommendations);
  } catch {
    return err(unavailable);
  }
}
