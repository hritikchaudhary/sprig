"use server";

import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { plants, rooms, species } from "@/db/schema";
import { plantCover } from "@/lib/plant-columns";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { ok } from "@/lib/result";

// Load once per opening. Filtering the short display index locally keeps the
// query private and avoids a network round trip on each keystroke.
export async function findGardenPlants() {
  const owner = await requireUserId();
  return ok(
    await unscopedDb
      .select({
        ...plantCover,
        room: rooms.name,
        species: species.canonicalName,
        common: species.commonName,
      })
      .from(plants)
      .leftJoin(rooms, and(eq(rooms.id, plants.roomId), eq(rooms.userId, owner)))
      .leftJoin(species, eq(species.id, plants.speciesId))
      .where(and(eq(plants.userId, owner), isNull(plants.archivedAt)))
      .orderBy(desc(plants.createdAt), asc(plants.id)),
  );
}
