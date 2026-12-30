import { SettingsShell } from "@/components/settings/SettingsShell";
import { RoomsTagsUI } from "@/components/settings/RoomsTagsUI";
import { organization } from "@/lib/organization";
import { requireUserId } from "@/lib/tenant";
import { aiAvailability } from "@/lib/ai/availability";

export const metadata = { title: "Rooms, tags and collections" };

export default async function RoomsSettingsPage() {
  const owner = await requireUserId();
  const [lists, availability] = await Promise.all([organization(owner), aiAvailability(owner)]);
  return (
    <SettingsShell title="Rooms & tags">
      <RoomsTagsUI {...lists} aiEnabled={availability === "ready"} />
    </SettingsShell>
  );
}
