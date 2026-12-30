"use server";
import { asc, eq } from "drizzle-orm";
import { tags } from "@/db/schema";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { saveName, removeNamed, setMembership } from "@/lib/organization";
import { err } from "@/lib/result";

export async function listTags() {
  const userId = await requireUserId();
  return unscopedDb.select().from(tags).where(eq(tags.userId, userId)).orderBy(asc(tags.name));
}

export async function createTag(name: string, color?: string) {
  const userId = await requireUserId();
  if (color !== undefined && (typeof color !== "string" || color.length > 64)) return err("Check the color.");
  return saveName(userId, "tag", name, (tx, trimmed) =>
    tx.insert(tags).values({ userId, name: trimmed, color }).onConflictDoNothing().returning(),
  );
}

export async function deleteTag(id: string) {
  return removeNamed(await requireUserId(), "tag", id);
}

export async function attachTag(plantId: string, tagId: string) {
  return setMembership(await requireUserId(), plantId, "tag", tagId, true);
}

export async function detachTag(plantId: string, tagId: string) {
  return setMembership(await requireUserId(), plantId, "tag", tagId, false);
}
