import { AppShell } from "@/components/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";

// Loading UI for the Garden grid. Keeps the AppShell frame (header + nav) in
// place and stands in a card grid that mirrors GardenGrid's columns, so the
// page doesn't collapse to blank while plants load. Decorative — the live
// region announces the loading state for assistive tech.
export default function GardenLoading() {
  return (
    <AppShell
      activeTab="garden"
      title="My garden"
      subtitle={<span className="block h-6 w-48 max-w-full rounded bg-(--soft)" aria-hidden />}
    >
      <div role="status" aria-live="polite">
        <span className="sr-only">Loading your garden…</span>
        <Skeleton className="mb-5 h-11 w-full max-w-sm rounded-full" />
        <Skeleton className="mb-6 h-10 w-full max-w-lg rounded-full" />
        <div className="garden grid">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="aspect-square w-full rounded-(--radius-xl)" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
