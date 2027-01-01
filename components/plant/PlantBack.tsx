"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Glyph } from "@/components/ui/Glyph";

const destinations = new Map([
  ["/", "Today"],
  ["/calendar", "Calendar"],
  ["/plants", "Garden"],
  ["/plants/list", "Garden"],
  ["/plants/rooms", "Rooms"],
  ["/plants/wishlist", "Wishlist"],
]);

function navigationHistory() {
  return (
    window as Window & {
      navigation?: EventTarget & {
        currentEntry?: { index: number };
        entries(): { index: number; url: string | null }[];
      };
    }
  ).navigation;
}

function subscribe(onChange: () => void) {
  const nav = navigationHistory();
  nav?.addEventListener("currententrychange", onChange);
  return () => nav?.removeEventListener("currententrychange", onChange);
}

// Skip earlier visits to this plant and its editor. A deep link or an
// unrelated previous page always gets a working link back to the garden.
function originForPlant() {
  const nav = navigationHistory();
  const index = nav?.currentEntry?.index;
  if (!nav || index === undefined) return;
  const entries = nav
    .entries()
    .filter((entry) => entry.index < index)
    .reverse();
  for (const entry of entries) {
    if (!entry.url) return;
    const url = new URL(entry.url);
    if (url.origin !== location.origin) return;
    if (url.pathname === location.pathname || url.pathname === location.pathname + "/edit") continue;
    if (destinations.has(url.pathname))
      return { href: url.pathname + url.search + url.hash, delta: entry.index - index };
    return;
  }
}

function backHref() {
  return originForPlant()?.href ?? "/plants";
}

export function PlantBack() {
  // A route can render before the browser publishes the corresponding
  // history entry. Reconcile after commit and whenever a tab changes the URL.
  const href = useSyncExternalStore(subscribe, backHref, () => "/plants");
  const name = destinations.get(href.split(/[?#]/, 1)[0]) ?? "Garden";
  return (
    <Link
      href={href}
      className="link"
      aria-label={"Back to " + name}
      onNavigate={(event) => {
        const current = originForPlant();
        if (!current) return;
        event.preventDefault();
        window.history.go(current.delta);
      }}
    >
      <Glyph name="left" size={17} />
      {name}
    </Link>
  );
}
