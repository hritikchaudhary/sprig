"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { undoCare } from "@/lib/actions/plants";
import { undoTask } from "@/lib/actions/tasks";
import type { CareActivity } from "@/lib/queries";
import { gardenDate } from "@/lib/garden-time";
import { useGardenZone } from "@/components/GardenTime";
import { PlantPhoto } from "@/components/plant/PlantPhoto";
import { useToast } from "@/components/ui/Toaster";
import { Glyph } from "@/components/ui/Glyph";
import { taskLabels, taskVerbs } from "./CareKind";
import { Undo2 } from "lucide-react";

function ActivityRow({ entry: e, today }: { entry: CareActivity; today: boolean }) {
  const zone = useGardenZone();
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const busy = useRef(false);
  const task = e.label || taskLabels[e.taskType];
  const label =
    e.action === "done"
      ? e.label
        ? "Completed " + e.label
        : taskVerbs[e.taskType]
      : e.action === "skip"
        ? "Skipped " + task
        : "Snoozed " + task;
  const detail =
    e.action === "snooze" && e.next ? " until " + gardenDate(e.next, zone) : today ? " today" : "";
  function undo() {
    if (busy.current) return;
    busy.current = true;
    setError("");
    start(async () => {
      try {
        const result = e.oneOff
          ? await undoTask(e.id, e.at)
          : await undoCare({ plantId: e.plant.id, logId: e.id });
        if (!result.ok) {
          toast.error(result.error);
          router.refresh();
          return;
        }
        toast.success("Care restored");
        const key = e.oneOff ? "task-" + e.id : e.scheduleId;
        requestAnimationFrame(() => {
          const restored = Array.from(document.querySelectorAll<HTMLElement>("[data-care]")).find(
            (b) => b.dataset.care === key,
          );
          (restored ?? document.getElementById("caretitle") ?? document.getElementById("main"))?.focus();
        });
      } catch {
        setError("Couldn’t confirm Undo. Refresh and try again.");
      } finally {
        busy.current = false;
      }
    });
  }
  return (
    <li className="mini log">
      <PlantPhoto plant={e.plant} />
      <div className="grow">
        <div className="title wrap-anywhere">{e.plant.nickname}</div>
        <div className="meta wrap-anywhere">
          {label}
          {detail}
          {e.reversible && e.next != null && e.action !== "snooze" && ` · Next ${gardenDate(e.next, zone)}`}
        </div>
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
      </div>
      {e.reversible ? (
        <button
          type="button"
          className="link"
          aria-label={`Undo ${label.toLowerCase()} for ${e.plant.nickname}`}
          onClick={undo}
          disabled={pending}
          aria-busy={pending}
        >
          <Undo2 aria-hidden size={18} />
          Undo
        </button>
      ) : (
        <small className="muted">Recorded</small>
      )}
    </li>
  );
}

export function Activity({
  items,
  collapsible = false,
  today = true,
}: {
  items: CareActivity[];
  collapsible?: boolean;
  today?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible);
  const id = useId();
  if (!items.length) return null;
  const label = today ? "Today’s activity" : "Recorded activity";
  return (
    <>
      {collapsible ? (
        <button className="fold" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
          <span className="down">
            <Glyph name="done" size={18} />
          </span>
          {items.every((e) => e.action === "done") ? "Completed" : label} ({items.length}){" "}
          <Glyph name="down" size={16} />
        </button>
      ) : (
        <h3 className="avtitle font-sans tracking-normal">{label}</h3>
      )}
      <ul id={id} className="activity-list" hidden={!open}>
        {items.map((e) => (
          <ActivityRow key={(e.oneOff ? "task-" : "log-") + e.id} entry={e} today={today} />
        ))}
      </ul>
    </>
  );
}
