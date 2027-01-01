"use client";
import Link from "next/link";
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Glyph } from "@/components/ui/Glyph";
import { Dialog } from "@/components/ui/Dialog";
import { PlantPhoto } from "./PlantPhoto";
import { findGardenPlants } from "@/lib/actions/finder";

export function PlantFinder() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [garden, setGarden] = useState<Awaited<ReturnType<typeof findGardenPlants>>>();
  const invoker = useRef<HTMLElement | null>(null);
  const generation = useRef(0);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);

  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setGarden(undefined);
    try {
      const items = await findGardenPlants();
      if (request === generation.current) setGarden(items);
    } catch {
      if (request === generation.current)
        setGarden({ ok: false, error: "Couldn’t load your garden. Check your connection and try again." });
    }
  }, []);
  const show = useCallback(
    (from: HTMLElement | null) => {
      invoker.current = from;
      setQuery("");
      setOpen(true);
      void load();
    },
    [load],
  );

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.shiftKey ||
        !(e.metaKey || e.ctrlKey) ||
        e.key.toLowerCase() !== "k"
      )
        return;
      if (document.querySelector('[role="dialog"],[role="alertdialog"],dialog[open]')) return;
      e.preventDefault();
      show(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    }
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("keydown", shortcut);
      invalidate();
    };
  }, [invalidate, show]);

  const q = query.trim().toLocaleLowerCase();
  const items = garden?.ok
    ? garden.data.filter((plant) =>
        [plant.nickname, plant.room ?? "Unassigned", plant.species, plant.common].some((part) =>
          part?.toLocaleLowerCase().includes(q),
        ),
      )
    : [];
  function close() {
    invalidate();
    setOpen(false);
    setGarden(undefined);
  }
  function followResult() {
    // The destination owns focus. A delayed close animation must not
    // pull it back from the Add dialog or the new plant page.
    invoker.current = null;
    close();
  }
  return (
    <>
      <button
        type="button"
        className="icon"
        onClick={(e) => show(e.currentTarget)}
        title="Search plants (⌘ or Ctrl + K)"
        aria-label="Search plants"
        aria-keyshortcuts="Control+K Meta+K"
        aria-haspopup="dialog"
      >
        <Glyph name="search" size={22} />
      </button>
      <Dialog
        title="Find a plant"
        className="finder"
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        restoreFocus={() => invoker.current?.focus({ preventScroll: true })}
      >
        <div className="fieldsearch">
          <Glyph name="search" />
          <input
            type="search"
            ref={search}
            className="pr-11 [&::-webkit-search-cancel-button]:appearance-none"
            aria-label="Search by plant or room"
            placeholder="Search by plant or room"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (results.current) results.current.scrollTop = 0;
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              const first = results.current?.querySelector<HTMLAnchorElement>("a.mini");
              if (!first || !["Enter", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              if (e.key === "Enter") first.click();
              else first.focus();
            }}
          />
          {query && (
            <button
              aria-label="Clear search"
              className="icon absolute right-0 top-0"
              onClick={() => {
                setQuery("");
                search.current?.focus();
                if (results.current) results.current.scrollTop = 0;
              }}
            >
              <X size={17} aria-hidden />
            </button>
          )}
        </div>
        <div id="found" className="overscroll-contain" ref={results} aria-busy={!garden}>
          {!garden ? (
            <p role="status" className="muted py-6">
              Loading plants…
            </p>
          ) : !garden.ok ? (
            <div role="alert" className="py-5">
              {garden.error}
              <button className="link" onClick={load}>
                Retry search
              </button>
            </div>
          ) : !items.length ? (
            <div className="empty" role="status">
              <Glyph name="garden" size={32} />
              <h3>{q ? "No plants found" : "Your garden is empty"}</h3>
              {q ? (
                <p>Try a different name or room.</p>
              ) : (
                <Link className="btn mt-4" href="/plants/new" onNavigate={followResult} scroll={false}>
                  Add plant
                </Link>
              )}
            </div>
          ) : (
            <>
              <span role="status" className="sr-only">
                {items.length} results
              </span>
              {items.map((plant) => (
                <Link
                  key={plant.id}
                  href={`/plants/${plant.id}`}
                  className="mini"
                  onKeyDown={(e) => {
                    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                    const link = e.currentTarget;
                    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                    e.preventDefault();
                    const next =
                      e.key === "ArrowDown" ? link.nextElementSibling : link.previousElementSibling;
                    if (next instanceof HTMLAnchorElement) next.focus();
                    else if (e.key === "ArrowUp") search.current?.focus();
                  }}
                  onNavigate={followResult}
                  prefetch={false}
                >
                  <PlantPhoto plant={plant} />
                  <div className="grow">
                    <span className="title ellipsis">{plant.nickname}</span>
                    <span className="meta">{plant.room ?? "Unassigned"}</span>
                  </div>
                  <Glyph name="right" size={16} />
                </Link>
              ))}
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}
