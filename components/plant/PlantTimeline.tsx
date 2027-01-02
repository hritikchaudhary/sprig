"use client";
import { clientRequestId } from "@/lib/client-request-id";
import { useGardenZone } from "@/components/GardenTime";
import { gardenDay, gardenDate, gardenTimestamp } from "@/lib/garden-time";
import { useLayoutEffect, useState, useRef, useTransition } from "react";

import type { Photo, Plant, Schedule, CareLogEntry } from "@/db/schema";
import { Glyph } from "@/components/ui/Glyph";
import { showPlantTab } from "@/components/ui/Tabs";
import { CareIcon, taskVerbs } from "@/components/today/CareKind";
import { Button } from "@/components/ui/Button";
import { Label, Textarea } from "@/components/ui/Field";
import { BlurhashImage } from "@/components/ui/BlurhashImage";
import { addNote, deleteNote } from "@/lib/actions/notes";
import { deleteCareLogEntry, undoCare } from "@/lib/actions/plants";
import { imageUrl } from "@/lib/imagePaths";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Trash, Undo2 } from "lucide-react";

type NoteEntry = {
  id: string;
  body: string;
  photoId: string | null;
  occurredAt: number;
};

type TimelineProps = {
  today: string;
  preview?: boolean;
  timeline: { careLog: CareLogEntry[]; notes: NoteEntry[] };
  photos: Photo[];
  schedules: Schedule[];
  plant: Plant;
};

export function PlantTimeline({ timeline, photos, plant, schedules, preview = false, today }: TimelineProps) {
  const zone = useGardenZone();
  const addLink = useRef<HTMLAnchorElement>(null);
  function focusEditor() {
    if (preview) addLink.current?.focus({ preventScroll: true });
    else editor.current?.focus({ preventScroll: true });
  }
  const draft = useRef<{ body: string; requestId: string } | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [pending, start] = useTransition();
  const [status, setStatus] = useState("");
  const confirm = useConfirm();

  // Keep text typed into the server-rendered field before onChange was attached.
  useLayoutEffect(() => {
    const initial = editor.current?.value;
    if (initial) setNoteBody(initial);
  }, []);

  const current = new Map(schedules.map((s) => [s.id, s]));
  // History deletion is always separate. Only the latest change to a still
  // matching schedule can offer recovery after the short-lived toast is gone.
  function canUndo(log: CareLogEntry) {
    return (
      plant.archivedAt === null &&
      log.priorNextDueAt != null &&
      log.scheduleId != null &&
      !!log.appliedRevision &&
      log.appliedRevision === current.get(log.scheduleId)?.revision
    );
  }
  function describe(log: CareLogEntry) {
    const task = (log.scheduleId && current.get(log.scheduleId)?.customLabel) || log.taskType;
    return task + " " + (log.action === "done" ? "completion" : log.action);
  }

  async function undo(log: CareLogEntry, trigger: HTMLButtonElement) {
    if (pending || log.priorNextDueAt == null || !canUndo(log)) return;
    if (
      !(await confirm({
        trigger,
        title: "Undo " + describe(log) + "?",
        description:
          "Restore the previous due date of " +
          gardenTimestamp(log.priorNextDueAt, zone) +
          " and remove this care entry from " +
          plant.nickname +
          "’s timeline.",
        confirmLabel: "Undo care",
      }))
    )
      return;
    setBusy("undo:" + log.id);
    setError("");
    setStatus("");
    start(async () => {
      try {
        const result = await undoCare({ plantId: plant.id, logId: log.id });
        if (!result.ok) setError(result.error);
        else setStatus("Care restored.");
      } catch {
        setError("Could not confirm Undo. Check Timeline before retrying.");
      } finally {
        setBusy("");
        focusEditor();
      }
    });
  }

  const items = [
    ...timeline.careLog.map((c) => ({
      kind: "log" as const,
      occurredAt: c.occurredAt,
      log: c,
    })),
    ...timeline.notes.map((n) => ({
      kind: "note" as const,
      occurredAt: n.occurredAt,
      note: n,
    })),
    ...photos.map((p) => ({
      kind: "photo" as const,
      occurredAt: p.takenAt,
      photo: p,
    })),
  ].sort((a, b) => b.occurredAt - a.occurredAt);

  function save() {
    if (pending || !noteBody.trim()) return;
    const input =
      draft.current?.body === noteBody ? draft.current : { body: noteBody, requestId: clientRequestId() };
    draft.current = input;
    setBusy("save");
    setStatus("");
    setError("");
    start(async () => {
      try {
        const result = await addNote({ plantId: plant.id, ...input });
        if (!result.ok) return setError(result.error);
        draft.current = null;
        setNoteBody((current) => (current === input.body ? "" : current));
        setStatus("Note added");
        editor.current?.focus({ preventScroll: true });
      } catch {
        setError("Could not confirm the save. Check your connection and retry this note.");
      } finally {
        setBusy("");
      }
    });
  }

  async function remove(item: (typeof items)[number], trigger: HTMLButtonElement) {
    if (pending || item.kind === "photo") return;
    const note = item.kind === "note";
    if (
      !(await confirm(
        note
          ? {
              trigger,
              title: "Delete this note?",
              description:
                "Permanently remove this note from " +
                plant.nickname +
                "’s timeline? “" +
                item.note.body.slice(0, 140) +
                (item.note.body.length > 140 ? "…" : "") +
                "”",
              confirmLabel: "Delete note",
              danger: true,
            }
          : {
              trigger,
              title: "Remove this history entry?",
              description:
                "Remove " +
                describe(item.log) +
                " for " +
                plant.nickname +
                " on " +
                gardenDate(item.occurredAt, zone) +
                "? The schedule and next due date will stay unchanged.",
              confirmLabel: "Remove entry",
              danger: true,
            },
      ))
    )
      return;
    const id = note ? item.note.id : item.log.id;
    setBusy(id);
    setError("");
    setStatus("");
    start(async () => {
      try {
        const result = note
          ? await deleteNote(plant.id, id)
          : await deleteCareLogEntry({ plantId: plant.id, logId: id });
        if (!result.ok) return setError(result.error);
        setStatus(note ? "Note deleted" : "History entry removed");
        focusEditor();
      } catch {
        setError("Could not confirm removal. Refresh the timeline before retrying.");
      } finally {
        setBusy("");
      }
    });
  }

  function renderEvent(item: (typeof items)[number], index: number) {
    const stamp = gardenTimestamp(item.occurredAt, zone);
    const day = gardenDay(item.occurredAt, zone);
    const age = Math.round((Date.parse(today) - Date.parse(day)) / 86400000);
    const when =
      age >= 0 && age < 7 ? (age === 0 ? "Today" : age === 1 ? "Yesterday" : age + " days ago") : stamp;
    const time = (
      <time className="meta" dateTime={new Date(item.occurredAt).toISOString()} title={stamp}>
        {when}
      </time>
    );
    if (item.kind === "photo") {
      return (
        <li key={"photo:" + item.photo.id}>
          <button
            type="button"
            className="mini note w-full"
            onClick={() => {
              showPlantTab("photos");
              requestAnimationFrame(() => document.getElementById("photo-" + item.photo.id)?.focus());
            }}
          >
            <span className="photo">
              <BlurhashImage
                src={imageUrl(plant.id, item.photo.id, "thumb")}
                blurhash={item.photo.blurhash}
                alt={plant.nickname}
              />
            </span>
            <span className="grow min">
              {time}
              <span className="entry">
                Photo added{item.photo.id === plant.heroPhotoId ? " · Cover" : ""}
              </span>
            </span>
            <Glyph name="right" size={16} />
          </button>
        </li>
      );
    }
    const log = item.kind === "log" ? item.log : null;
    const id = item.kind === "note" ? item.note.id : item.log.id;
    const task = log ? describe(log) : "";
    return (
      <li key={item.kind + ":" + id} className="mini note">
        <span className={log ? "taskicon " + log.taskType : "taskicon"}>
          {log ? <CareIcon type={log.taskType} size={19} /> : <Glyph name="note" size={19} />}
        </span>
        <div className="grow min">
          {time}
          {item.kind === "note" ? (
            <p className="entry">{item.note.body}</p>
          ) : (
            <>
              <p className="entry">
                {item.log.action === "done"
                  ? taskVerbs[item.log.taskType]
                  : item.log.action === "skip"
                    ? "Skipped " + item.log.taskType
                    : "Snoozed " + item.log.taskType}
                {item.log.scheduleId && current.get(item.log.scheduleId)?.customLabel
                  ? " · " + current.get(item.log.scheduleId)?.customLabel
                  : ""}
              </p>
              {item.log.reason && <p className="meta wrap-anywhere">{item.log.reason}</p>}
              {canUndo(item.log) && (
                <button
                  type="button"
                  className="link"
                  disabled={pending}
                  aria-busy={busy === "undo:" + id}
                  aria-label={"Undo " + task + " from " + stamp}
                  onClick={(event) => void undo(item.log, event.currentTarget)}
                >
                  <Undo2 size={15} aria-hidden />
                  Undo
                </button>
              )}
            </>
          )}
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={pending}
          loading={busy === id}
          aria-label={
            (log ? "Delete " + log.taskType + " entry" : "Delete note") +
            " from " +
            stamp +
            ", item " +
            (index + 1)
          }
          onClick={(event) => void remove(item, event.currentTarget)}
        >
          <Trash className="size-4 text-(--mute)" aria-hidden />
        </Button>
      </li>
    );
  }
  return (
    <>
      <div className="between subheading">
        <h3>{preview ? "Latest note" : "Timeline"}</h3>
        <a
          ref={addLink}
          className="link"
          href={"?tab=timeline#journal-note"}
          onClick={(event) => {
            if (event.metaKey || event.shiftKey || event.ctrlKey || event.altKey) return;
            event.preventDefault();
            if (preview) showPlantTab("timeline");
            requestAnimationFrame(() => document.getElementById("journal-note")?.focus());
          }}
        >
          <Glyph name="plus" size={18} />
          Add note
        </a>
      </div>
      {preview ? (
        <>
          {timeline.notes.length ? (
            <ol>{items.filter((it) => it.kind === "note").map(renderEvent)}</ol>
          ) : (
            <p className="muted">Record a new leaf or a change in routine.</p>
          )}
          {timeline.careLog.length > 0 && (
            <>
              <div className="between subheading">
                <h3>Today’s activity</h3>
              </div>
              <ol>{items.filter((it) => it.kind === "log").map(renderEvent)}</ol>
            </>
          )}
          {error && (
            <p role="alert" className="danger">
              {error}
            </p>
          )}
          <p role="status" className="meta empty:hidden">
            {status}
          </p>
        </>
      ) : (
        <>
          <ol>
            {items.map(renderEvent)}
            <li className="mini">
              <span className="taskicon">
                <Glyph name="garden" size={19} />
              </span>
              <div>
                <time className="meta" dateTime={gardenDay(plant.createdAt, zone)}>
                  {gardenDate(plant.createdAt, zone)}
                </time>
                Added to your garden
              </div>
            </li>
          </ol>
          <div className="gap journal-composer">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <Label htmlFor="journal-note">Journal note</Label>
              <Textarea
                id="journal-note"
                ref={editor}
                placeholder="Jot down a note about this plant…"
                value={noteBody}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.metaKey || event.ctrlKey) &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    if (!event.repeat) save();
                  }
                }}
                aria-describedby={error ? "journal-error" : undefined}
                onChange={(event) => {
                  setNoteBody(event.target.value);
                  setError("");
                  setStatus("");
                }}
              />
              {error && (
                <p id="journal-error" role="alert" className="mt-2 text-sm text-(--color-warn-500)">
                  {error}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="text-sm text-(--color-leaf-700)">
                  {status}
                </p>
                <Button
                  type="submit"
                  aria-keyshortcuts="Control+Enter Meta+Enter"
                  title="Add note (⌘ or Ctrl + Enter)"
                  disabled={!noteBody.trim() || pending}
                  loading={busy === "save"}
                >
                  Add note
                </Button>
              </div>
            </form>
          </div>
        </>
      )}
    </>
  );
}
