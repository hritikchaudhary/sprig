import { Suspense } from "react";
import GardenLoading from "@/components/plant/GardenLoading";
import Link from "next/link";
import { Sprout, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { GardenGrid } from "@/components/plant/GardenGrid";
import { GardenControls } from "@/components/plant/GardenFilterBar";
import { getGarden } from "@/lib/garden-view";
import { gardenHeading } from "@/components/plant/GardenHeading";
import { type GardenPageProps } from "@/lib/garden-filters";

export const metadata = { title: "Garden" };

export default function GardenPage(props: GardenPageProps) {
  // Keep the grid fallback local to the grid. The detail and Add routes have
  // different shapes and should not load a second copy of the garden shell.
  return (
    <Suspense fallback={<GardenLoading />}>
      <Garden {...props} />
    </Suspense>
  );
}

async function Garden({ searchParams }: GardenPageProps) {
  const result = await getGarden(searchParams);
  const { rows, controls } = result;
  const { archived: isArchive, query, room, safety } = controls.filters;
  const { petSafety } = controls;

  return (
    <AppShell activeTab="garden" {...gardenHeading(result)}>
      <GardenControls view="grid" {...controls} />
      {rows.length === 0 ? (
        query || room || safety || controls.filters.due ? (
          <Empty
            icon="🔍"
            title="No matches"
            message={
              query
                ? `Nothing in your ${isArchive ? "archive" : "garden"} matches “${query}”. Try a different name, species, or room.`
                : "No plants match these filters. Try a different room or safety filter."
            }
            action={
              <Button asChild variant="secondary">
                <Link href={isArchive ? "/plants?archived=1" : "/plants"}>
                  <X className="h-4 w-4" /> Reset all filters
                </Link>
              </Button>
            }
          />
        ) : (
          <Empty
            icon={isArchive ? "📦" : "🌱"}
            title={isArchive ? "Nothing archived" : "No plants yet"}
            message={
              isArchive
                ? "Plants you archive will show up here. They keep their full history. Restore them at any time."
                : "Start with a name. Add a photo or care schedule whenever you like."
            }
            action={
              !isArchive && (
                <Button asChild>
                  <Link href="/plants/new">
                    <Sprout className="h-4 w-4" /> Add a plant
                  </Link>
                </Button>
              )
            }
          />
        )
      ) : (
        <GardenGrid rows={rows} petSafety={petSafety} />
      )}
    </AppShell>
  );
}
