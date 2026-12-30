import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Card, CardBody } from "@/components/ui/Card";
import { GardenGrid } from "@/components/plant/GardenGrid";
import { Empty } from "@/components/ui/Empty";
import { Button } from "@/components/ui/Button";
import { GardenControls } from "@/components/plant/GardenFilterBar";
import { getGarden } from "@/lib/garden-view";
import type { GardenPageProps } from "@/lib/garden-filters";
import { Plus } from "lucide-react";

export const metadata = { title: "Plants by room" };

export default async function RoomsPage({ searchParams }: GardenPageProps) {
  const { rows: plants, rooms, controls } = await getGarden(searchParams);

  const byRoom = new Map<string | null, typeof plants>();
  for (const r of plants) {
    const key = r.room?.id ?? null;
    if (!byRoom.has(key)) byRoom.set(key, []);
    byRoom.get(key)!.push(r);
  }

  return (
    <AppShell
      activeTab="garden"
      title={controls.filters.archived ? "Archive" : "Rooms"}
      trailing={
        <Button size="sm" asChild>
          <Link aria-label="Manage rooms" href="/settings/rooms">
            <Plus className="h-4 w-4" /> Manage
          </Link>
        </Button>
      }
    >
      <GardenControls view="rooms" {...controls} />
      {plants.length === 0 &&
      (controls.filters.query || controls.filters.room || controls.filters.safety || controls.filters.due) ? (
        <Empty
          icon="🔍"
          title="No matches"
          message="Try another room or search."
          action={
            <Link
              className="underline"
              href={controls.filters.archived ? "/plants/rooms?archived=1" : "/plants/rooms"}
            >
              Reset all filters
            </Link>
          }
        />
      ) : rooms.length === 0 && !byRoom.has(null) ? (
        <Empty icon="🏠" title="No rooms yet" message="Add rooms to organize where plants live." />
      ) : (
        <div className="space-y-5">
          {[...rooms, { id: null, name: "Unassigned", emoji: "🪴", lightLevel: null }].map((room) => {
            const occupants = byRoom.get(room.id) ?? [];
            if (
              !occupants.length &&
              (controls.filters.query ||
                controls.filters.room ||
                controls.filters.safety ||
                controls.filters.due)
            )
              return null;
            return (
              <section key={room.id ?? "unassigned"}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="text-2xl wrap-anywhere tracking-tight">
                    {room.emoji} {room.name}
                    {room.lightLevel && (
                      <span className="text-sm font-normal"> · {room.lightLevel.replaceAll("_", " ")}</span>
                    )}
                  </h2>
                  <span className="text-[12px] text-(--color-ink-muted)">
                    {occupants.length} plant{occupants.length === 1 ? "" : "s"}
                  </span>
                </div>
                {occupants.length === 0 ? (
                  <Card>
                    <CardBody>
                      <p className="text-[13px] text-(--color-ink-muted)">No plants here yet.</p>
                    </CardBody>
                  </Card>
                ) : (
                  <GardenGrid rows={occupants} petSafety={controls.petSafety} />
                )}
              </section>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
