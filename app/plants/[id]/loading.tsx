import { AppShell } from "@/components/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";

export default function PlantLoading() {
  return (
    <AppShell activeTab="garden">
      <div role="status">
        <span className="sr-only">Loading plant…</span>
        <div className="crumb between">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-10 w-24 rounded-full" />
        </div>
        <div className="plantpage">
          <div className="portrait">
            <div className="portrait-frame">
              <Skeleton className="photo" />
            </div>
          </div>
          <div className="record space-y-4">
            <Skeleton className="h-12 w-4/5" />
            <Skeleton className="h-6 w-3/5" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
