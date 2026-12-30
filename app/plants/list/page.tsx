import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Empty } from "@/components/ui/Empty";
import { GardenControls } from "@/components/plant/GardenFilterBar";
import { GardenGrid } from "@/components/plant/GardenGrid";
import { gardenHeading } from "@/components/plant/GardenHeading";
import { getGarden } from "@/lib/garden-view";
import type { GardenPageProps } from "@/lib/garden-filters";

export const metadata = { title: "Garden list" };

export default async function PlantsListPage({ searchParams }: GardenPageProps) {
  const result = await getGarden(searchParams);
  const { rows, controls } = result;
  return (
    <AppShell activeTab="garden" {...gardenHeading(result)}>
      <GardenControls view="list" {...controls} />
      {rows.length ? (
        <GardenGrid view="list" rows={rows} petSafety={controls.petSafety} />
      ) : (
        <Empty
          title="No plants to show"
          message="Try another room or clear your filters."
          action={
            <Link
              className="link"
              href={controls.filters.archived ? "/plants/list?archived=1" : "/plants/list"}
            >
              Reset all filters
            </Link>
          }
        />
      )}
    </AppShell>
  );
}
