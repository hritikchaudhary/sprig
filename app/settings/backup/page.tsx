import { SettingsShell } from "@/components/settings/SettingsShell";
import { DataActions } from "@/components/settings/DataActions";
import { count, eq } from "drizzle-orm";
import { unscopedDb as db } from "@/lib/db";
import { getCurrentUser, requireUserId } from "@/lib/tenant";
import { plants, photos, wishlist } from "@/db/schema";

export const metadata = { title: "Data and backup" };

export default async function DataPage() {
  const userId = await requireUserId();
  const [user, [p], [ph], [w]] = await Promise.all([
    getCurrentUser(),
    db.select({ v: count() }).from(plants).where(eq(plants.userId, userId)),
    db.select({ v: count() }).from(photos).where(eq(photos.userId, userId)),
    db.select({ v: count() }).from(wishlist).where(eq(wishlist.userId, userId)),
  ]);
  return (
    <SettingsShell title="Data & backup">
      <DataActions
        garden={user?.name ? user.name + "’s garden" : "your garden"}
        inventory={{ plants: p.v, photos: ph.v, wishlist: w.v }}
      />
    </SettingsShell>
  );
}
