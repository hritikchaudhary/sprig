"use client";
import { useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { Dialog } from "@/components/ui/Dialog";
import { Glyph } from "@/components/ui/Glyph";
import { Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { SafetyBadge } from "@/components/plant/SafetyBadge";
import { useToast } from "@/components/ui/Toaster";
import { addToWishlist, removeFromWishlist, restoreWishlistEntry } from "@/lib/actions/wishlist";
import { getRecommendations } from "@/lib/actions/recommend";
import { Plus, Sparkles, X } from "lucide-react";
import type { WishlistRow } from "@/db/schema";

const AddWishPlant = dynamic(() => import("./AddPlantFlow").then((mod) => mod.AddPlantFlow), {
  loading: () => <p role="status">Opening plant details…</p>,
});

type Rec = { common_name: string; canonical_name: string; why: string };

export function WishlistUI({
  items,
  rooms,
  today,
  aiEnabled = false,
  petSafety = true,
}: {
  items: WishlistRow[];
  today: string;
  rooms: { id: string; name: string; emoji: string | null }[];
  aiEnabled?: boolean;
  petSafety?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [acquire, setAcquire] = useState<WishlistRow>();
  const trigger = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  function newWish() {
    setError("");
    setOpen(true);
  }
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [recPending, recStart] = useTransition();
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [recError, setRecError] = useState<string | null>(null);

  const [busy, setBusy] = useState("");
  const [itemError, setItemError] = useState<{ id: string; message: string }>();
  const [removed, setRemoved] = useState<{ id: string; entry: Parameters<typeof restoreWishlistEntry>[0] }[]>(
    [],
  );
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const lock = useRef(false);

  function mutate(id: string, work: () => Promise<void>, report: (error: string) => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(id);
    setError("");
    setItemError(undefined);
    setMessage("");
    start(async () => {
      try {
        await work();
      } catch {
        report("Could not confirm this change. Check the wishlist and retry.");
      } finally {
        lock.current = false;
        setBusy("");
      }
    });
  }
  function add() {
    const next = name.trim();
    if (!next) {
      input.current?.focus();
      return setError("Enter a plant name.");
    }
    mutate(
      "add",
      async () => {
        const result = await addToWishlist(next);
        if (!result.ok) return setError(result.error);
        setName((current) => (current.trim() === next ? "" : current));
        setMessage("Added " + next + " to the wishlist.");
        setOpen(false);
      },
      setError,
    );
  }
  function restore(id: string, entry: Parameters<typeof restoreWishlistEntry>[0]) {
    mutate(
      "restore:" + id,
      async () => {
        const result = await restoreWishlistEntry(entry);
        if (!result.ok) return setError(result.error);
        setRemoved((previous) => previous.filter((row) => row.id !== id));
        setMessage("Restored " + entry.canonicalName + ".");
      },
      setError,
    );
  }
  function remove(item: WishlistRow) {
    const report = (message: string) => setItemError({ id: item.id, message });
    mutate(
      "remove:" + item.id,
      async () => {
        const result = await removeFromWishlist(item.id);
        if (!result.ok) return report(result.error);
        setRemoved((previous) => [...previous, { id: item.id, entry: result.data }]);
        trigger.current?.focus({ preventScroll: true });
        toast.success("Removed " + item.canonicalName, {
          action: { label: "Undo", onClick: () => restore(item.id, result.data) },
        });
      },
      report,
    );
  }
  function suggest() {
    if (recPending) return;
    setRecError(null);
    setRecs(null);
    recStart(async () => {
      try {
        const result = await getRecommendations();
        if (!result.ok) return setRecError(result.error);
        setRecs(result.data);
      } catch {
        setRecError("Could not load suggestions. Check your connection and retry.");
      }
    });
  }
  function addSuggestion(rec: Rec) {
    setRecError(null);
    mutate(
      "suggestion:" + rec.canonical_name,
      async () => {
        const result = await addToWishlist(rec.canonical_name);
        if (!result.ok) return setRecError(result.error);
        setRecs((previous) => previous?.filter((r) => r.canonical_name !== rec.canonical_name) ?? null);
        setMessage("Added " + rec.common_name + " to the wishlist.");
      },
      setRecError,
    );
  }

  return (
    <>
      <div className="headline between">
        <div className="min">
          <h1>Wishlist</h1>
          <p>Plants you’d like to bring home.</p>
        </div>
        <button ref={trigger} className="btn sub" type="button" aria-haspopup="dialog" onClick={newWish}>
          <Glyph name="plus" size={18} />
          New wish
        </button>
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        busy={pending}
        title="Add to wishlist"
        focusSelector="#wish-name"
        restoreFocus={() => trigger.current?.focus({ preventScroll: true })}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <label className="field">
            Plant name
            <input
              ref={input}
              id="wish-name"
              maxLength={500}
              required
              value={name}
              readOnly={pending}
              placeholder="e.g. Boston fern"
              aria-label="Plant name to add to wishlist"
              aria-describedby={error ? "wish-error" : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setError("");
                setMessage("");
              }}
            />
          </label>
          {aiEnabled && (
            <p className="meta mt-2">
              Your provider may receive the name to suggest light needs and safety information. Verify these
              before buying.
            </p>
          )}
          {error && (
            <p role="alert" className="danger mt-2" id="wish-error">
              {error}
            </p>
          )}
          <div className="row foot">
            <Button
              className="flex-1"
              variant="secondary"
              type="button"
              disabled={pending}
              onClick={() => {
                setName("");
                setOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button className="flex-1" type="submit" loading={busy === "add"}>
              Add to wishlist
            </Button>
          </div>
        </form>
      </Dialog>
      {acquire && (
        <AddWishPlant
          dialog
          aiReady={aiEnabled}
          rooms={rooms}
          today={today}
          wish={{
            id: acquire.id,
            name: (acquire.commonName?.trim() || acquire.canonicalName).slice(0, 300),
            canonicalName: acquire.canonicalName,
            onDismiss: () => setAcquire(undefined),
            restoreFocus: () => opener.current?.focus({ preventScroll: true }),
          }}
        />
      )}
      {message && (
        <p role="status" className="meta mb-3 wrap-anywhere">
          {message}
        </p>
      )}
      {error && !open && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
      {!items.length ? (
        <div className="empty">
          <Glyph name="heart" size={30} />
          <h3>A little room to grow</h3>
          <p>Save a plant to find later.</p>
          <button type="button" className="btn" onClick={newWish}>
            <Glyph name="plus" size={18} />
            Add to wishlist
          </button>
        </div>
      ) : (
        <ul className="wishgrid" aria-label="Wishlist plants">
          {items.map((item) => (
            <li key={item.id} className="wish">
              <div>
                <div className="row">
                  <span className="taskicon">
                    <Glyph name="heart" />
                  </span>
                  <div className="grow min">
                    <h3>{item.commonName || item.canonicalName}</h3>
                    {item.commonName && <p className="meta italic wrap-anywhere">{item.canonicalName}</p>}
                  </div>
                  <button
                    type="button"
                    className="icon"
                    aria-label={"Remove " + item.canonicalName + " from wishlist"}
                    disabled={pending}
                    aria-busy={busy === "remove:" + item.id}
                    onClick={() => remove(item)}
                  >
                    <X size={19} aria-hidden />
                  </button>
                </div>
                {(item.lightRequirement || (petSafety && item.toxicity != null)) && (
                  <div className="row flex-wrap mt-3">
                    {item.lightRequirement && (
                      <Chip tone="neutral">{item.lightRequirement.replaceAll("_", " ")} light</Chip>
                    )}
                    {petSafety && item.toxicity != null && <SafetyBadge toxicity={item.toxicity} />}
                  </div>
                )}
                {item.note && <p className="entry mt-3">{item.note}</p>}
                {itemError?.id === item.id && (
                  <p role="alert" className="danger">
                    {itemError.message}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="link"
                aria-label={"Add " + item.canonicalName + " to garden"}
                aria-haspopup="dialog"
                disabled={pending}
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setAcquire(item);
                }}
              >
                <Glyph name="plus" size={18} />
                Add to garden
              </button>
            </li>
          ))}
        </ul>
      )}
      {removed.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer py-2">Removed on this page ({removed.length})</summary>
          <p>Restore these entries before leaving the page.</p>
          {removed.map(({ id, entry }) => (
            <Button
              className="min-h-11 h-auto py-2"
              key={id}
              disabled={pending}
              loading={busy === "restore:" + id}
              variant="ghost"
              onClick={() => restore(id, entry)}
            >
              Restore {entry.canonicalName}
            </Button>
          ))}
        </details>
      )}
      {aiEnabled && (
        <Card className="wish-ideas">
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px] text-(--color-ink-muted)">
                Suggest plants using your room names, light levels and species list. These details go to your
                AI provider.
              </p>
              <Button
                size="sm"
                variant="secondary"
                loading={recPending}
                className="whitespace-nowrap"
                onClick={suggest}
              >
                <Sparkles className="h-4 w-4" /> Suggest
              </Button>
            </div>
            {recError && (
              <div
                role="alert"
                className="rounded-(--radius-md) bg-(--color-warn-500)/10 p-3 text-[13px] text-(--color-warn-600)"
              >
                {recError}
              </div>
            )}
            {recPending && <p role="status">Finding suggestions…</p>}
            {recs?.length === 0 && !recError && !recPending && (
              <p role="status">No more suggestions. Try again or use New wish.</p>
            )}
            {recs && recs.length > 0 && (
              <ul className="divide-y divide-(--color-border)">
                {recs.map((r) => (
                  <li key={r.canonical_name} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium">{r.common_name}</p>
                      <p className="text-[12px] italic text-(--color-ink-muted)">{r.canonical_name}</p>
                      <p className="mt-0.5 text-[13px] text-(--color-ink-muted)">{r.why}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      aria-label={`Add ${r.common_name} to wishlist`}
                      loading={busy === "suggestion:" + r.canonical_name}
                      onClick={() => addSuggestion(r)}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      )}
    </>
  );
}
