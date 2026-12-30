"use client";
import { RotateCw } from "lucide-react";
import { useRefresh } from "./PullToRefresh";
import { cn } from "@/lib/utils";

export function HeaderRefreshButton() {
  const { pending, refresh } = useRefresh();
  return (
    <button
      type="button"
      aria-label="Refresh"
      onClick={refresh}
      disabled={pending}
      aria-busy={pending}
      className="rounded-full px-2 text-(--color-ink-muted) hover:bg-(--color-surface-2)"
    >
      <RotateCw className={cn("size-4", pending && "animate-spin")} />
      Refresh
    </button>
  );
}
