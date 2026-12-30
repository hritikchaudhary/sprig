import { format } from "date-fns";
import { listRooms } from "@/lib/actions/rooms";
import { nowMs } from "@/lib/queries";
import { getSettings } from "@/lib/actions/settings";
import { AppShell } from "@/components/AppShell";
import { WishlistUI } from "@/components/plant/WishlistUI";
import { listWishlist } from "@/lib/actions/wishlist";
import { aiAvailability } from "@/lib/ai/availability";
import { requireUserId } from "@/lib/tenant";

export const metadata = { title: "Wishlist" };

export default async function WishlistPage() {
  const [items, availability, settings, rooms] = await Promise.all([
    listWishlist(),
    requireUserId().then(aiAvailability),
    getSettings(),
    listRooms(),
  ]);
  const aiEnabled = availability === "ready";
  return (
    <AppShell activeTab="wishlist">
      <WishlistUI
        petSafety={settings?.petSafety ?? true}
        items={items}
        aiEnabled={aiEnabled}
        today={format(nowMs(), "yyyy-MM-dd")}
        rooms={rooms.map(({ id, name, emoji }) => ({ id, name, emoji }))}
      />
    </AppShell>
  );
}
