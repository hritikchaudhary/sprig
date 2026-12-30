import { aiAvailability } from "@/lib/ai/availability";
import { requireUserId } from "@/lib/tenant";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getPlant } from "@/lib/queries";
import { listRooms } from "@/lib/actions/rooms";
import { PlantEditor } from "@/components/plant/PlantEditor";

export async function EditPlant({ id, dialog = false }: { id: string; dialog?: boolean }) {
  const [row, rooms, availability] = await Promise.all([
    getPlant(id),
    listRooms(),
    aiAvailability(await requireUserId()),
  ]);
  if (!row) notFound();
  const editor = (
    <PlantEditor
      dialog={dialog}
      aiEnabled={availability === "ready"}
      plant={row.plant}
      species={row.species}
      rooms={rooms.map(({ id, name, emoji }) => ({ id, name, emoji }))}
    />
  );
  if (dialog) return editor;
  return (
    <AppShell activeTab="garden" title={"Edit " + row.plant.nickname}>
      <div className="standalone-form">{editor}</div>
    </AppShell>
  );
}
