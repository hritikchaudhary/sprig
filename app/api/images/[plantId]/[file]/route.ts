import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { plants, photos } from "@/db/schema";
import { getOptionalUserId } from "@/lib/tenant";
import { storage } from "@/lib/storage";

const ALLOWED = new RegExp(`^[a-f0-9-]+-(thumb|card|full)\\.webp$`);

export async function GET(_req: Request, ctx: { params: Promise<{ plantId: string; file: string }> }) {
  const { plantId, file } = await ctx.params;
  if (!/^[a-f0-9-]+$/.test(plantId)) return new NextResponse("Not found", { status: 404 });
  if (!ALLOWED.test(file)) return new NextResponse("Not found", { status: 404 });

  // Ownership check: only serve images for plants belonging to the caller.
  // A miss is reported as 404 so the route never confirms another user's id.
  const userId = await getOptionalUserId();
  if (!userId) return new NextResponse("Not found", { status: 404 });
  const [owned] = await unscopedDb
    .select({ id: plants.id })
    .from(plants)
    .innerJoin(photos, eq(photos.plantId, plants.id))
    .where(
      and(
        eq(plants.id, plantId),
        eq(plants.userId, userId),
        eq(photos.userId, userId),
        eq(photos.id, file.replace(/-(thumb|card|full)\.webp$/, "")),
      ),
    )
    .limit(1);
  if (!owned) return new NextResponse("Not found", { status: 404 });

  const key = `${plantId}/${file}`;

  // Always stream from the authenticated origin. Expiring object links can
  // outlive a session and may point at hosts outside the app's image CSP.
  const data = await storage.get(key);
  if (!data) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
    },
  });
}
