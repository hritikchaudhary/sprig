import "server-only";
import { endOfDay } from "date-fns";
import { countPlants, listPlants, nowMs } from "./queries";
import { plantSafety } from "./safety";
import { listRooms } from "./actions/rooms";
import { getSettings } from "./actions/settings";
import { readFilters, type GardenPageProps } from "./garden-filters";

export async function getGarden(searchParams: GardenPageProps["searchParams"]) {
  const params = await searchParams;
  const { query, archived, room, sort } = readFilters(params, false);
  const [all, counts, rooms, settings] = await Promise.all([
    listPlants({ search: query, archived, roomId: room, sort }),
    countPlants(),
    listRooms(),
    getSettings(),
  ]);
  const petSafety = settings?.petSafety ?? true;
  const filters = readFilters(params, petSafety);
  const safe = filters.safety
    ? all.filter((row) => plantSafety(row.species?.toxicity).level === filters.safety)
    : all;
  const end = endOfDay(nowMs()).getTime();
  const rows = filters.due
    ? safe.filter((row) => row.care.nextDueAt != null && row.care.nextDueAt <= end)
    : safe;
  if (sort === "due") rows.sort((a, b) => (a.care.nextDueAt ?? Infinity) - (b.care.nextDueAt ?? Infinity));
  return {
    rows,
    rooms,
    controls: {
      filters,
      petSafety,
      counts,
      matched: rows.length,
      rooms: rooms.map(({ id, name, emoji }) => ({ id, name, emoji })),
    },
  };
}
