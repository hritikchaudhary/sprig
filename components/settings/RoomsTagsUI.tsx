"use client";
import { useRef, useState, type FormEvent } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useHydrated } from "@/lib/use-hydrated";
import { X } from "lucide-react";
import { createRoom, deleteRoom } from "@/lib/actions/rooms";
import { createTag, deleteTag } from "@/lib/actions/tags";
import { createCollection, deleteCollection } from "@/lib/actions/collections";
import { LightMeter } from "@/components/settings/LightMeter";

type Row = { id: string; name: string; count: number; emoji?: string | null; lightLevel?: string | null };
const labels = {
  room: { title: "Rooms", name: "Room", remove: deleteRoom },
  tag: { title: "Tags", name: "Tag", remove: deleteTag },
  collection: { title: "Collections", name: "Collection", remove: deleteCollection },
};

export function Names({
  kind,
  items,
  sheet,
}: {
  kind: keyof typeof labels;
  items: Row[];
  sheet?: { onCancel: () => void; onBusy: (next: boolean) => void };
}) {
  const hydrated = useHydrated();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🪴");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const label = labels[kind];

  async function add(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setMessage("");
    const value = name.trim();
    if (!value || items.some((row) => row.name.toLowerCase() === value.toLowerCase())) {
      setError(!value ? "Enter a " + kind + " name." : "A " + kind + " with that name already exists.");
      input.current?.focus();
      return;
    }
    sheet?.onBusy(true);
    setBusy("add");
    try {
      const result = await (kind === "room"
        ? createRoom({ name: value, emoji: emoji.trim() })
        : kind === "tag"
          ? createTag(value)
          : createCollection(value));
      if (!result.ok) return setError(result.error);
      setName("");
      setMessage(value + " added.");
      if (kind === "room") setEmoji("🪴");
    } catch {
      setError("Could not confirm the addition. Refresh the list before retrying.");
    } finally {
      sheet?.onBusy(false);
      setBusy(undefined);
      input.current?.focus();
    }
  }

  async function remove(item: Row, trigger: HTMLButtonElement) {
    if (busy) return;
    const count = item.count + " linked " + (item.count === 1 ? "plant" : "plants");
    const accepted = await confirm({
      trigger,
      title: `Remove ${item.name}?`,
      danger: true,
      confirmLabel: "Remove",
      description:
        (kind === "room"
          ? "This moves " + count + " to Unassigned."
          : "This removes the " + kind + " from " + count + ".") + " Plants and their history are kept.",
    });
    if (!accepted) return;
    setError("");
    setMessage("");
    sheet?.onBusy(true);
    setBusy(item.id);
    try {
      const result = await label.remove(item.id);
      if (!result.ok) return setError(result.error);
      setMessage(item.name + " removed.");
      input.current?.focus();
    } catch {
      setError("Could not confirm removal. Check the list and retry.");
    } finally {
      sheet?.onBusy(false);
      setBusy(undefined);
    }
  }

  const list = (
    <ul aria-label={label.title} className="divide-y divide-(--color-border)">
      {items.map((row) => (
        <li key={row.id} className="flex items-center justify-between gap-2">
          <div className="min-w-0 py-2">
            <span className="wrap-anywhere text-[15px]">
              {row.emoji} {row.name}
            </span>
            <p className="text-[13px] text-(--color-ink-muted)">
              {row.count} {row.count === 1 ? "plant" : "plants"}
              {row.lightLevel && " · " + row.lightLevel.replaceAll("_", " ")}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            disabled={!!busy}
            loading={busy === row.id}
            aria-label={`Remove ${kind} ${row.name}`}
            onClick={(event) => remove(row, event.currentTarget)}
          >
            <X className="size-4" />
          </Button>
        </li>
      ))}
    </ul>
  );
  return (
    <Card className={sheet ? "manage-rooms" : undefined}>
      {!sheet && (
        <CardHeader>
          <CardTitle>{label.title}</CardTitle>
        </CardHeader>
      )}
      <CardBody className="space-y-2 pt-1">
        {sheet && list}
        <form method="post" className="flex flex-wrap items-end gap-2" onSubmit={add}>
          {kind === "room" && !sheet && (
            <div className="w-16">
              <Label htmlFor="room-emoji">Emoji</Label>
              <Input
                id="room-emoji"
                aria-label="Room emoji"
                disabled={!hydrated}
                maxLength={32}
                readOnly={!!busy}
                value={emoji}
                onChange={(e) => setEmoji(e.target.value)}
              />
            </div>
          )}
          <div className="min-w-28 flex-1">
            <Label htmlFor={kind + "-name"}>{sheet ? "New room" : label.name + " name"}</Label>
            <Input
              ref={input}
              id={kind + "-name"}
              name={kind}
              disabled={!hydrated}
              value={name}
              readOnly={!!busy}
              maxLength={200}
              aria-describedby={error ? kind + "-error" : undefined}
              aria-invalid={!!error}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
            />
          </div>
          <div className={sheet ? "row w-full" : undefined}>
            {sheet && (
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                disabled={!!busy}
                onClick={sheet.onCancel}
              >
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              className={sheet ? "flex-1" : undefined}
              disabled={!hydrated || !!busy}
              loading={busy === "add"}
            >
              Add {kind}
            </Button>
          </div>
        </form>
        {error && (
          <p id={kind + "-error"} role="alert" className="text-sm text-(--color-warn-600)">
            {error}
          </p>
        )}
        <p role="status" className="text-sm text-(--color-leaf-700)">
          {message}
        </p>
        {!sheet && list}
      </CardBody>
    </Card>
  );
}

export function RoomsTagsUI({
  rooms,
  tags,
  collections,
  aiEnabled,
}: {
  rooms: Row[];
  tags: Row[];
  collections: Row[];
  aiEnabled: boolean;
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-(--color-ink-muted)">
        Change a plant’s room in Edit. Assign tags and collections in Info. Counts include archived plants.
      </p>
      <Names kind="room" items={rooms} />
      {aiEnabled && <LightMeter rooms={rooms} />}
      <Names kind="tag" items={tags} />
      <Names kind="collection" items={collections} />
    </div>
  );
}
