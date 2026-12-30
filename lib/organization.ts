import "server-only";
import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { unscopedDb as db } from "@/lib/db";
import { user } from "@/db/auth-schema";
import { collections, plantCollections, plants, plantTags, rooms, tags } from "@/db/schema";
import { hasOwnerConflict, ownershipError } from "@/lib/garden-ownership";
import { ok, err } from "@/lib/result";

type Kind = "room" | "tag" | "collection";
const tableFor = { room: rooms, tag: tags, collection: collections };

export function refreshOrganization() {
  revalidatePath("/settings/rooms");
  revalidatePath("/settings");
  revalidatePath("/plants", "layout");
  revalidatePath("/");
}

type Created = { id: string; userId: string | null; name: string };
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Serialize name checks per garden. Keep existing capitalization and any
// legacy records, and handle frontend or concurrent duplicate submissions.
export async function saveName(
  owner: string,
  kind: Kind,
  name: string,
  write: (tx: Transaction, trimmed: string) => Promise<Created[]>,
  currentId?: string,
) {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed || trimmed.length > 200) return err("Enter a name between 1 and 200 characters.");
  const table = tableFor[kind];
  const result = await db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, owner)).for("update");
    const [duplicate] = await tx
      .select({ id: table.id })
      .from(table)
      .where(
        and(
          eq(table.userId, owner),
          sql`lower(${table.name})=lower(${trimmed})`,
          currentId ? ne(table.id, currentId) : undefined,
        ),
      )
      .limit(1);
    if (duplicate) return err("A " + kind + " with that name already exists.");
    const [row] = await write(tx, trimmed);
    if (!row) return err("Could not save this " + kind + ". Check the list and try again.");
    return ok(row);
  });
  if (result.ok) refreshOrganization();
  return result;
}

export async function removeNamed(owner: string, kind: Kind, id: string) {
  const table = tableFor[kind];
  const result = await db.transaction(async (tx) => {
    const target = and(eq(table.userId, owner), eq(table.id, id));
    const [record] = await tx.select({ id: table.id }).from(table).where(target).for("update");
    if (!record) return err("This " + kind + " no longer exists.");
    if (
      await hasOwnerConflict(tx, owner, {
        table: kind === "room" ? "rooms" : kind === "tag" ? "tags" : "collections",
        id,
      })
    )
      return err(ownershipError);
    await tx.delete(table).where(target);
    return ok(null);
  });
  if (!result.ok) return result;
  refreshOrganization();
  return ok(null);
}

// Lock both ends until the join commits. A foreign ID, deleted label or
// concurrent plant removal must never create or remove another user's link.
export async function setMembership(
  owner: string,
  plantId: string,
  kind: Exclude<Kind, "room">,
  id: string,
  add: boolean,
) {
  const table = tableFor[kind];
  const result = await db.transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: plants.id })
      .from(plants)
      .innerJoin(table, eq(table.userId, plants.userId))
      .where(and(eq(plants.userId, owner), eq(plants.id, plantId), eq(table.id, id)))
      .for("key share");
    if (!owned) return err("Plant or " + kind + " not found. Refresh to see current assignments.");
    const link = { userId: owner, plantId };
    if (kind === "tag") {
      if (add)
        await tx
          .insert(plantTags)
          .values({ ...link, tagId: id })
          .onConflictDoNothing();
      else
        await tx
          .delete(plantTags)
          .where(and(eq(plantTags.userId, owner), eq(plantTags.plantId, plantId), eq(plantTags.tagId, id)));
    } else {
      if (add)
        await tx
          .insert(plantCollections)
          .values({ ...link, collectionId: id })
          .onConflictDoNothing();
      else
        await tx
          .delete(plantCollections)
          .where(
            and(
              eq(plantCollections.userId, owner),
              eq(plantCollections.plantId, plantId),
              eq(plantCollections.collectionId, id),
            ),
          );
    }
    return ok(null);
  });
  revalidatePath(`/plants/${plantId}`);
  revalidatePath("/settings/rooms");
  revalidatePath("/settings");
  return result;
}

export async function organization(owner: string, plantId?: string) {
  const belongs = and(eq(plants.userId, owner), plantId ? eq(plants.id, plantId) : undefined);
  const [allRooms, allTags, allCollections] = await Promise.all([
    plantId
      ? []
      : db
          .select({
            id: rooms.id,
            name: rooms.name,
            emoji: rooms.emoji,
            lightLevel: rooms.lightLevel,
            count: count(plants.id),
          })
          .from(rooms)
          .leftJoin(plants, and(eq(plants.roomId, rooms.id), belongs))
          .where(eq(rooms.userId, owner))
          .groupBy(rooms.id)
          .orderBy(asc(rooms.position), asc(rooms.name)),
    db
      .select({ id: tags.id, name: tags.name, count: count(plants.id) })
      .from(tags)
      .leftJoin(plantTags, and(eq(plantTags.tagId, tags.id), eq(plantTags.userId, owner)))
      .leftJoin(plants, and(eq(plants.id, plantTags.plantId), belongs))
      .where(eq(tags.userId, owner))
      .groupBy(tags.id)
      .orderBy(asc(tags.name)),
    db
      .select({ id: collections.id, name: collections.name, count: count(plants.id) })
      .from(collections)
      .leftJoin(
        plantCollections,
        and(eq(plantCollections.collectionId, collections.id), eq(plantCollections.userId, owner)),
      )
      .leftJoin(plants, and(eq(plants.id, plantCollections.plantId), belongs))
      .where(eq(collections.userId, owner))
      .groupBy(collections.id)
      .orderBy(asc(collections.name)),
  ]);
  return { rooms: allRooms, tags: allTags, collections: allCollections };
}
