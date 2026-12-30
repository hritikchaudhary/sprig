import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";
import { Today } from "@/components/today/Today";

export const metadata = { title: "Today" };

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <AppShell activeTab="today">
          <div role="status">
            <span className="sr-only">Loading tasks…</span>
            <div className="welcome">
              <div className="intro min">
                <Skeleton className="mb-4 h-5 w-56 max-w-full" />
                <Skeleton className="mb-4 h-12 w-full max-w-[450px]" />
                <Skeleton className="h-5 w-64 max-w-full" />
              </div>
              <div className="art" />
            </div>
            <div className="dashboard">
              <div>
                <div className="dashheading">
                  <Skeleton className="h-8 w-44 max-w-full" />
                </div>
                {[0, 1, 2, 3].map((i) => (
                  <div className="task" key={i}>
                    <Skeleton className="size-16 shrink-0 rounded-2xl" />
                    <div className="grow">
                      <Skeleton className="h-5 w-44 max-w-full" />
                      <Skeleton className="mt-2 h-4 w-28 max-w-full" />
                    </div>
                    <Skeleton className="size-11 shrink-0 rounded-full" />
                  </div>
                ))}
              </div>
              <Skeleton className="h-72 w-full rounded-(--radius)" />
            </div>
          </div>
        </AppShell>
      }
    >
      <Today />
    </Suspense>
  );
}
