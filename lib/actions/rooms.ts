"use server";
import { saveName, removeNamed, refreshOrganization } from "@/lib/organization";
import { ok, err } from "@/lib/result";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { rooms } from "@/db/schema";

export async function listRooms() {
  const userId = await requireUserId();
  return unscopedDb
    .select()
    .from(rooms)
    .where(eq(rooms.userId, userId))
    .orderBy(asc(rooms.position), asc(rooms.name));
}

const level = z.enum(["low", "medium", "bright_indirect", "direct"]);
const room = z.strictObject({
  name: z.string(),
  emoji: z.string().trim().max(32).optional(),
  lightLevel: level.optional(),
});

export async function createRoom(opts: z.input<typeof room>) {
  const userId = await requireUserId();
  const result = room.safeParse(opts);
  if (!result.success) return err("Check the room name, emoji and light level.");
  return saveName(userId, "room", result.data.name, (tx, name) =>
    tx
      .insert(rooms)
      .values({ ...result.data, name, userId })
      .onConflictDoNothing()
      .returning(),
  );
}

export async function deleteRoom(id: string) {
  return removeNamed(await requireUserId(), "room", id);
}

export async function renameRoom(id: string, name: string) {
  const userId = await requireUserId();
  return saveName(
    userId,
    "room",
    name,
    (tx, trimmed) =>
      tx
        .update(rooms)
        .set({ name: trimmed, updatedAt: Date.now() })
        .where(and(eq(rooms.id, id), eq(rooms.userId, userId)))
        .returning(),
    id,
  );
}

export async function setRoomLight(id: string, lightLevel: z.infer<typeof level>) {
  const userId = await requireUserId();
  if (!level.safeParse(lightLevel).success) return err("Choose a valid light level.");
  const [saved] = await unscopedDb
    .update(rooms)
    .set({ lightLevel, updatedAt: Date.now() })
    .where(and(eq(rooms.id, id), eq(rooms.userId, userId)))
    .returning({ id: rooms.id, name: rooms.name });
  if (!saved) return err("Room not found. Choose another room.");
  refreshOrganization();
  return ok(saved);
}
