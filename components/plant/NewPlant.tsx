import { aiAvailability } from "@/lib/ai/availability";
import { requireUserId } from "@/lib/tenant";
import { listRooms } from "@/lib/actions/rooms";
import { AddPlantFlow } from "./AddPlantFlow";
import { format } from "date-fns";
import { nowMs } from "@/lib/queries";

export async function NewPlant({ dialog = false }: { dialog?: boolean }) {
  const [rooms, availability] = await Promise.all([listRooms(), aiAvailability(await requireUserId())]);
  return (
    <AddPlantFlow
      dialog={dialog}
      today={format(nowMs(), "yyyy-MM-dd")}
      aiReady={availability === "ready"}
      rooms={rooms.map(({ id, name, emoji }) => ({ id, name, emoji }))}
    />
  );
}
