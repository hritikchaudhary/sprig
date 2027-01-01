"use client";

import * as RT from "@radix-ui/react-tabs";
import { useSearchParams } from "next/navigation";
import { useLayoutEffect, type ReactNode } from "react";

const tabs = ["overview", "timeline", "care", "photos", "info"] as const;
type PlantTab = (typeof tabs)[number];

export function showPlantTab(next: PlantTab, anchor?: string) {
  const url = new URL(location.href);
  if (url.searchParams.get("tab") === next && url.hash === (anchor ? "#" + anchor : "")) return;
  url.searchParams.set("tab", next);
  url.hash = anchor ?? "";
  // Keep the selected panel shareable while Back leaves the plant in one step.
  window.history.replaceState(null, "", url);
}

export function PlantTabs({ children }: { children: ReactNode }) {
  const query = useSearchParams().get("tab");
  const value = tabs.find((tab) => tab === query) ?? "overview";

  useLayoutEffect(() => {
    const hash = location.hash.slice(1);
    if (value !== "care" || !hash.startsWith("schedule-")) return;
    const target = document.getElementById(hash);
    const editor = target?.closest("details");
    if (editor) editor.open = true;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center", behavior: "instant" });
  }, [value]);

  return (
    <RT.Root
      value={value}
      onValueChange={(next) => {
        const tab = tabs.find((item) => item === next);
        if (tab) showPlantTab(tab);
      }}
    >
      <RT.List className="subnav" aria-label="Plant details">
        {tabs.map((tab) => (
          <RT.Trigger key={tab} value={tab}>
            {tab[0].toUpperCase() + tab.slice(1)}
          </RT.Trigger>
        ))}
      </RT.List>
      {children}
    </RT.Root>
  );
}

export function TabsContent({ children, value }: { children: ReactNode; value: PlantTab }) {
  return (
    <RT.Content forceMount value={value} className="tabpane data-[state=inactive]:hidden">
      {children}
    </RT.Content>
  );
}
