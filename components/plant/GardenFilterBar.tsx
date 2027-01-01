"use client";
import { useRef, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Glyph } from "@/components/ui/Glyph";
import { Dialog } from "@/components/ui/Dialog";
import { AlertTriangle, PawPrint, X } from "lucide-react";
import Link from "next/link";
import { gardenHref, sortOptions, type GardenFilters, type GardenView } from "@/lib/garden-filters";

type Room = { id: string; name: string; emoji: string | null };
type Selection = Pick<GardenFilters, "room" | "sort" | "safety" | "due">;

function GardenFilterBar({
  rooms,
  selected,
  petSafety,
  onApply,
}: {
  rooms: Room[];
  selected: GardenFilters;
  petSafety: boolean;
  onApply: (next: Selection) => void;
}) {
  const { room: activeRoom, sort: activeSort, safety: activeSafety } = selected;
  const filter = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [draft, setDraft] = useState({
    room: activeRoom,
    sort: activeSort,
    safety: activeSafety,
    due: !!selected.due,
  });

  const activeFilterCount =
    (activeRoom ? 1 : 0) +
    (activeSort !== "lastUpdated" ? 1 : 0) +
    (activeSafety ? 1 : 0) +
    (selected.due ? 1 : 0);

  return (
    <>
      <button
        type="button"
        ref={filter}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={activeFilterCount > 0 ? "pill active" : "pill"}
        aria-label={activeFilterCount ? "Filters · " + activeFilterCount + " applied" : "Filters"}
        onClick={() => {
          setDraft({ room: activeRoom, sort: activeSort, safety: activeSafety, due: !!selected.due });
          setMore(!!(activeRoom || activeSafety));
          setOpen(true);
        }}
      >
        <Glyph name="sort" size={18} /> Filters{activeFilterCount > 0 && " · " + activeFilterCount}
      </button>
      <Dialog
        restoreFocus={() => filter.current?.focus({ preventScroll: true })}
        open={open}
        onOpenChange={setOpen}
        title="Filter and sort"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onApply(draft);
            setOpen(false);
          }}
        >
          <label className="field">
            Sort plants
            <select
              value={draft.sort}
              onChange={(event) => {
                const sort = sortOptions.find((option) => option.value === event.target.value);
                if (sort) setDraft({ ...draft, sort: sort.value });
              }}
            >
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {!selected.archived && (
            <label className="choice check-line">
              <input
                type="checkbox"
                checked={draft.due}
                onChange={(e) => setDraft({ ...draft, due: e.target.checked })}
              />
              Only plants due for care
            </label>
          )}
          <div className="between flex-wrap">
            <button
              type="button"
              className="link"
              onClick={() => setDraft({ room: "", sort: "lastUpdated", safety: "", due: false })}
            >
              Clear filters
            </button>
            <button
              type="button"
              className="link"
              aria-expanded={more}
              aria-controls="extra-filters"
              onClick={() => setMore(!more)}
            >
              {petSafety ? "Room and safety" : "Room"}
              <Glyph name="down" size={16} />
            </button>
          </div>
          <div id="extra-filters" className="space-y-3 mt-2" hidden={!more}>
            <fieldset className="min">
              <legend className="mb-2 font-bold text-sm">Room</legend>
              <div className="row flex-wrap">
                {[{ id: "", name: "All rooms" }, ...rooms, { id: "unassigned", name: "Unassigned" }].map(
                  (room) => (
                    <button
                      type="button"
                      key={room.id}
                      aria-pressed={draft.room === room.id}
                      onClick={() => setDraft({ ...draft, room: room.id })}
                      className={draft.room === room.id ? "pill active" : "pill"}
                    >
                      {room.name}
                    </button>
                  ),
                )}
              </div>
            </fieldset>
            {petSafety && (
              <fieldset className="min">
                <legend className="mb-2 font-bold text-sm">Pet safety</legend>
                <div className="row flex-wrap">
                  {[
                    { val: "", label: "All", Icon: null },
                    { val: "unknown", label: "Unknown", Icon: null },
                    { val: "safe", label: "Pet-safe", Icon: PawPrint },
                    { val: "toxic", label: "Toxic", Icon: AlertTriangle },
                  ].map(({ val, label, Icon }) => (
                    <button
                      type="button"
                      key={val}
                      aria-pressed={draft.safety === val}
                      onClick={() => setDraft({ ...draft, safety: val })}
                      className={draft.safety === val ? "pill active" : "pill"}
                    >
                      {Icon && <Icon size={15} aria-hidden />}
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          <div className="row foot">
            <Button className="flex-1" type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button className="flex-1" type="submit" aria-label="Apply filters">
              Apply
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

// Keep only the last card and an opaque history entry in this tab. A trip
// through plant tabs should return to the original row, even after resorting.
let returnCard: { entry: string; href: string; top: number } | undefined;

function currentEntryKey() {
  const nav = (window as Window & { navigation?: { currentEntry?: { key: string } | null } }).navigation;
  return nav?.currentEntry?.key;
}

function useGardenReturn() {
  useEffect(() => {
    function remember(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const card =
        event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a.plantcard") : null;
      if (!card) return;
      returnCard = {
        entry: currentEntryKey() ?? location.href,
        href: card.href,
        top: card.getBoundingClientRect().top,
      };
    }

    document.addEventListener("click", remember, true);
    const frame = requestAnimationFrame(() => {
      const key = currentEntryKey();
      if (!returnCard || (key ?? location.href) !== returnCard.entry) return;
      const { href, top } = returnCard;
      // Forward and Back can revisit this same entry. An unkeyed URL, however,
      // could be a fresh visit to Garden, so only use that fallback once.
      if (!key) returnCard = undefined;
      const card = Array.from(document.querySelectorAll<HTMLAnchorElement>("main a.plantcard")).find(
        (link) => link.href === href && link.getClientRects().length,
      );
      if (!card || (document.activeElement !== document.body && document.activeElement?.id !== "main"))
        return;
      card.focus({ preventScroll: true });
      window.scrollBy({ top: card.getBoundingClientRect().top - top, behavior: "instant" });
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("click", remember, true);
    };
  }, []);
}

// Keep typing and filter changes in the same draft. Only an acknowledgement
// of the latest intent may clear it. Back/Forward explicitly accept the URL.
export function GardenControls({
  view,
  filters,
  matched,
  counts,
  rooms,
  petSafety,
}: {
  view: GardenView;
  filters: GardenFilters;
  matched: number;
  counts: { active: number; archived: number };
  rooms: Room[];
  petSafety: boolean;
}) {
  useGardenReturn();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<GardenFilters>();
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = draft ?? filters;
  const { archived } = filters;
  const reset = () => {
    clearTimeout(timer.current);
    setDraft(undefined);
  };
  useEffect(() => {
    window.addEventListener("popstate", reset);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("popstate", reset);
    };
  }, []);
  if (
    draft &&
    !pending &&
    draft.query === filters.query &&
    gardenHref(view, draft) === gardenHref(view, filters)
  ) {
    setDraft(undefined);
  }

  function commit(next: GardenFilters, push = false) {
    clearTimeout(timer.current);
    const href = gardenHref(view, next);
    setDraft(next);
    start(() => {
      if (push) router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    });
  }
  function type(query: string) {
    clearTimeout(timer.current);
    const next = { ...current, query };
    setDraft(next);
    if (!composing.current) timer.current = setTimeout(() => commit(next), 280);
  }
  function clear() {
    input.current?.focus();
    commit({ ...current, query: "" });
  }
  const total = archived ? counts.archived : counts.active;
  const summary = [
    filters.room === "unassigned" ? "Unassigned" : rooms.find((r) => r.id === filters.room)?.name,
    filters.safety &&
      (filters.safety === "safe"
        ? "Pet-safe"
        : filters.safety === "unknown"
          ? "Safety unknown"
          : "Toxic to pets"),
    filters.due && "Due for care",
    filters.sort !== "lastUpdated" && sortOptions.find((o) => o.value === filters.sort)?.label,
  ]
    .filter(Boolean)
    .join(" · ");
  const switchTo = { ...current, archived: !current.archived };
  const archive = gardenHref(view, switchTo);
  // A second link may be tapped before the archive request has finished.
  function switchArchive() {
    clearTimeout(timer.current);
    setDraft(switchTo);
  }
  const leaving = () => clearTimeout(timer.current);
  return (
    <>
      <div className="between filterrow">
        <form
          role="search"
          className="fieldsearch"
          onSubmit={(event) => {
            event.preventDefault();
            if (!composing.current) commit(current);
          }}
        >
          <Glyph name="search" />
          <input
            ref={input}
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            aria-label="Search your garden"
            placeholder="Find a plant…"
            value={current.query}
            onChange={(event) => type(event.target.value)}
            onCompositionStart={() => {
              composing.current = true;
              clearTimeout(timer.current);
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              type(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || composing.current) return;
              if (event.key === "Escape" && current.query) {
                event.preventDefault();
                clear();
              }
            }}
            className="pr-11 [&::-webkit-search-cancel-button]:appearance-none"
          />
          {current.query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={clear}
              className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-(--color-ink-muted) hover:bg-(--color-surface-2)"
            >
              <X className="size-4" />
            </button>
          )}
        </form>
        <div className="row controls">
          <GardenFilterBar
            rooms={rooms}
            selected={current}
            petSafety={petSafety}
            onApply={(next) => commit({ ...current, ...next }, true)}
          />
          <nav className="switchview" aria-label="Garden views">
            {(["grid", "list"] as const).map((option) => (
              <Link
                key={option}
                href={gardenHref(option, current)}
                onNavigate={leaving}
                aria-label={option === "grid" ? "Grid" : "List"}
                title={option === "grid" ? "Grid view" : "List view"}
                aria-current={view === option ? "true" : undefined}
                className="icon"
              >
                <Glyph name={option} size={19} />
              </Link>
            ))}
          </nav>
        </div>
      </div>
      <div className="chiprail" role="group" aria-label="Filter by room">
        {[{ id: "", name: "All rooms" }, ...rooms, { id: "unassigned", name: "Unassigned" }].map(
          ({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-pressed={current.room === id}
              onClick={() => commit({ ...current, room: current.room === id ? "" : id }, true)}
              className={current.room === id ? "pill active" : "pill"}
            >
              {name}
            </button>
          ),
        )}
        {view !== "rooms" && (
          <Link className="link" href={gardenHref("rooms", current)} onNavigate={leaving}>
            <Glyph name="home" size={17} />
            Rooms
          </Link>
        )}
        <Link
          className="link"
          href={archive}
          onNavigate={switchArchive}
          title={current.archived ? "Show active plants" : counts.archived + " archived"}
        >
          <Glyph name="archive" size={17} />
          {current.archived ? "Active" : "Archive"}
        </Link>
      </div>
      {(summary || pending || view === "rooms") && (
        <div className="flex flex-wrap items-center gap-2 mb-4 text-sm muted" aria-busy={pending}>
          {pending && <span role="status">Updating garden…</span>}
          {view === "rooms" && (
            <span role="status" aria-label="Garden results">
              <span>
                {matched} of {total} {archived ? "archived plants" : total === 1 ? "plant" : "plants"}
              </span>
            </span>
          )}
          {summary && <span className="wrap-anywhere">{summary}</span>}
        </div>
      )}
    </>
  );
}
