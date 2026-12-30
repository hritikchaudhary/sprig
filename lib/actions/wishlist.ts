"use server";
import { revalidatePath } from "next/cache";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { unscopedDb as db } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { wishlist } from "@/db/schema";
import { user } from "@/db/auth-schema";
import { generateCareProfile } from "@/lib/ai/callSites";
import { aiAvailability } from "@/lib/ai/availability";
import { validPhoto, PHOTO_REQUIREMENTS } from "@/lib/photo-input";
import { findPlantReceipt, insertPlant, type CreatePlantInput } from "@/lib/plant-write";
import { ok, err } from "@/lib/result";

const entry = z.strictObject({
  canonicalName: z.string().trim().min(1).max(500),
  commonName: z.string().nullable(),
  lightRequirement: z.string().nullable(),
  toxicity: z.string().nullable(),
  note: z.string().nullable(),
});
type Entry = z.infer<typeof entry>;

export async function listWishlist() {
  const userId = await requireUserId();
  return db.select().from(wishlist).where(eq(wishlist.userId, userId)).orderBy(desc(wishlist.createdAt));
}

async function save(userId: string, raw: Entry) {
  const parsed = entry.safeParse(raw);
  if (!parsed.success) return err("Enter a plant name up to 500 characters.");
  const result = await db.transaction(async (tx) => {
    // Serialize only this account's short check/insert. Never hold a lock for AI.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const [duplicate] = await tx
      .select({ id: wishlist.id })
      .from(wishlist)
      .where(
        and(
          eq(wishlist.userId, userId),
          sql`lower(${wishlist.canonicalName})=lower(${parsed.data.canonicalName})`,
        ),
      );
    if (duplicate) return err("This plant is already on your wishlist.");
    await tx.insert(wishlist).values({ ...parsed.data, userId });
    return ok(null);
  });
  revalidatePath("/plants/wishlist");
  return result;
}

export async function addToWishlist(name: string, note?: string) {
  const userId = await requireUserId();
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed || trimmed.length > 500) return err("Enter a plant name up to 500 characters.");
  const item: Entry = {
    canonicalName: trimmed,
    commonName: null,
    lightRequirement: null,
    toxicity: null,
    note: note?.trim() || null,
  };
  if ((await aiAvailability(userId)) === "ready") {
    try {
      const care = await generateCareProfile({ canonicalName: trimmed });
      item.canonicalName = care.canonical_name || trimmed;
      item.commonName = care.common_name ?? null;
      item.lightRequirement = care.light_requirement ?? null;
      item.toxicity = care.toxicity ?? null;
    } catch {
      // A provider outage still permits a bare entry.
    }
  }
  return save(userId, item);
}

export async function removeFromWishlist(id: string) {
  const userId = await requireUserId();
  const [row] = await db
    .delete(wishlist)
    .where(and(eq(wishlist.id, id), eq(wishlist.userId, userId)))
    .returning({
      canonicalName: wishlist.canonicalName,
      commonName: wishlist.commonName,
      lightRequirement: wishlist.lightRequirement,
      toxicity: wishlist.toxicity,
      note: wishlist.note,
    });
  if (!row) return err("This wishlist entry is no longer available.");
  revalidatePath("/plants/wishlist");
  return ok(row);
}
export async function restoreWishlistEntry(item: Entry) {
  return save(await requireUserId(), item);
}
type Promotion = Pick<
  CreatePlantInput,
  "requestId" | "nickname" | "canonicalName" | "emoji" | "roomId" | "acquisitionSource" | "watering"
> & {
  file?: File;
  photoRequestId?: string;
};
export async function promoteToGarden(id: string, details?: Promotion) {
  const userId = await requireUserId();
  if (!id || typeof id !== "string" || (details && !z.uuid().safeParse(details.requestId).success))
    return err("Reopen this wish and try again.");
  const [row] = await db
    .select()
    .from(wishlist)
    .where(and(eq(wishlist.id, id), eq(wishlist.userId, userId)));
  if (!row) {
    // The transaction may have committed before the original response was lost.
    if (details?.requestId) {
      const prior = await findPlantReceipt(userId, details, !!details.file, details.photoRequestId);
      if (prior) return prior;
    }
    return err("This wishlist entry is no longer available.");
  }
  if (details?.file && !validPhoto(details.file)) return err(PHOTO_REQUIREMENTS);
  const canonicalName = details?.canonicalName === undefined ? row.canonicalName : details.canonicalName;
  const result = await insertPlant(
    userId,
    {
      nickname: details?.nickname ?? (row.commonName?.trim() || row.canonicalName).slice(0, 300),
      canonicalName,
      commonName: canonicalName === row.canonicalName ? row.commonName : null,
      requestId: details?.requestId,
      emoji: details?.emoji,
      roomId: details?.roomId,
      acquisitionDate: Date.now(),
      acquisitionSource: details?.acquisitionSource ?? "other",
      watering: details?.watering,
      notes: row.note,
      imageFile: details?.file
        ? {
            buffer: Buffer.from(await details.file.arrayBuffer()),
            mimeType: details.file.type,
            requestId: details.photoRequestId,
          }
        : undefined,
    },
    id,
  );
  revalidatePath("/plants/wishlist");
  return result;
}
