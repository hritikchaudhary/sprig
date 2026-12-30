import { AppShell } from "@/components/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";

export default function CalendarLoading() {
  return (
    <AppShell activeTab="calendar" title="Calendar">
      <div role="status" className="calendargrid">
        <span className="sr-only">Loading calendar…</span>
        <div className="space-y-3">
          <Skeleton className="mx-auto h-11 w-44" />
          <Skeleton className="aspect-[5/4] w-full rounded-(--radius-lg)" />
        </div>
        <Skeleton className="h-56 w-full rounded-(--radius-lg)" />
      </div>
    </AppShell>
  );
}
