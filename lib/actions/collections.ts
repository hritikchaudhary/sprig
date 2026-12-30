"use server";
import { asc, eq } from "drizzle-orm";
import { collections } from "@/db/schema";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { saveName, removeNamed, setMembership } from "@/lib/organization";
import { err } from "@/lib/result";

export async function listCollections() {
  const userId = await requireUserId();
  return unscopedDb
    .select()
    .from(collections)
    .where(eq(collections.userId, userId))
    .orderBy(asc(collections.name));
}

export async function createCollection(name: string, description?: string) {
  const userId = await requireUserId();
  if (description !== undefined && (typeof description !== "string" || description.length > 1000))
    return err("Check the description.");
  return saveName(userId, "collection", name, (tx, trimmed) =>
    tx.insert(collections).values({ userId, name: trimmed, description }).onConflictDoNothing().returning(),
  );
}

export async function deleteCollection(id: string) {
  return removeNamed(await requireUserId(), "collection", id);
}

export async function addPlantToCollection(plantId: string, collectionId: string) {
  return setMembership(await requireUserId(), plantId, "collection", collectionId, true);
}

export async function removePlantFromCollection(plantId: string, collectionId: string) {
  return setMembership(await requireUserId(), plantId, "collection", collectionId, false);
}
