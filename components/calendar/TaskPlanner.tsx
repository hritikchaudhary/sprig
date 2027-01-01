"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { TaskType } from "@/db/schema";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Glyph } from "@/components/ui/Glyph";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toaster";
import { taskLabels } from "@/components/today/CareKind";
import { intervalBounds } from "@/lib/intervals";
import { createTask } from "@/lib/actions/tasks";
import { upsertSchedule } from "@/lib/actions/schedules";
import { clientRequestId } from "@/lib/client-request-id";

type Choice = { id: string; nickname: string; room?: string };
export function TaskPlanner({
  plants,
  date,
  fixed = false,
  inline = false,
}: {
  plants: Choice[];
  date: string;
  fixed?: boolean;
  inline?: boolean;
}) {
  const singlePlant = fixed || plants.length === 1;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [busy, save] = useTransition();
  const lock = useRef(false);
  const dirty = useRef(false);
  const request = useRef("");
  const [error, setError] = useState("");
  const [kind, setKind] = useState<TaskType>("water");
  const [repeat, setRepeat] = useState(false);
  const [min, max] = intervalBounds[kind];
  const confirm = useConfirm();
  const toast = useToast();
  const router = useRouter();

  async function dismiss() {
    if (lock.current || busy) return;
    if (
      dirty.current &&
      !(await confirm({
        title: "Discard this task?",
        description: "Your unsaved date and care details will be lost.",
        confirmLabel: "Discard",
        danger: true,
      }))
    )
      return;
    setOpen(false);
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={fixed ? "Add task for " + plants[0]?.nickname : undefined}
        className={inline ? "link" : "btn sub"}
        aria-haspopup="dialog"
        onClick={() => {
          request.current = clientRequestId();
          dirty.current = false;
          setRepeat(false);
          setKind("water");
          setError("");
          setOpen(true);
        }}
      >
        <Glyph name="plus" size={18} />
        {inline && !fixed ? "Add a task" : "Add task"}
      </button>
      <Dialog
        title={plants.length ? "Add task" : "Add your first plant"}
        open={open}
        onOpenChange={(next) => {
          if (!next) void dismiss();
        }}
        busy={busy}
        restoreFocus={() => trigger.current?.focus({ preventScroll: true })}
      >
        {!plants.length ? (
          <>
            <p className="muted">A task needs a plant.</p>
            <div className="row foot">
              <button className="btn sub" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <Link href="/plants/new" className="btn">
                Add plant
              </Link>
            </div>
          </>
        ) : (
          <form
            onChange={() => {
              dirty.current = true;
              setError("");
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (lock.current || busy) return;
              const data = new FormData(event.currentTarget);
              const plantId = singlePlant ? plants[0].id : String(data.get("plant"));
              const day = String(data.get("day"));
              const title = kind === "custom" ? String(data.get("title") || "").trim() : taskLabels[kind];
              if (!title) {
                setError("Enter a task name.");
                event.currentTarget.querySelector<HTMLInputElement>("[name=title]")?.focus();
                return;
              }
              setError("");
              lock.current = true;
              save(async () => {
                try {
                  const result = repeat
                    ? await upsertSchedule({
                        plantId,
                        taskType: kind,
                        intervalDays: Number(data.get("interval")),
                        customLabel: kind === "custom" ? title : null,
                        nextDate: day,
                      })
                    : await createTask({ plantId, title, day, requestId: request.current });
                  if (!result.ok) {
                    setError(result.error);
                    return;
                  }
                  setOpen(false);
                  toast.success(repeat ? "Schedule added" : "Task added");
                  if (!fixed) router.push(`/calendar?m=${day.slice(0, 7)}&d=${day}`, { scroll: false });
                } catch {
                  setError("Couldn’t confirm the save. Check your connection and try again.");
                } finally {
                  lock.current = false;
                }
              });
            }}
          >
            <fieldset disabled={busy} className="min-w-0">
              {singlePlant ? (
                <p className="taskcontext row">
                  <Glyph name="garden" />
                  <strong>{plants[0].nickname}</strong>
                </p>
              ) : (
                <label className="field">
                  Plant
                  <select name="plant" required>
                    {plants.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nickname}
                        {p.room ? " · " + p.room : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="field">
                Care
                <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as TaskType)}>
                  {Object.entries(taskLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {value === "custom" ? "Custom task" : label}
                    </option>
                  ))}
                </select>
              </label>
              {kind === "custom" && (
                <label className="field">
                  Task name
                  <input name="title" required maxLength={200} />
                </label>
              )}
              <label className="field">
                Next date
                <input name="day" type="date" defaultValue={date} required />
              </label>
              <label className="choice check-line">
                <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />{" "}
                Repeat this task
              </label>
              {repeat && (
                <label className="field">
                  Every (days)
                  <input
                    name="interval"
                    type="number"
                    required
                    min={min}
                    max={max}
                    step={1}
                    defaultValue={Math.max(min, 7)}
                    key={kind}
                    inputMode="numeric"
                  />
                  <small className="muted">
                    Use {min}–{max} whole days.
                  </small>
                </label>
              )}
            </fieldset>
            {error && (
              <p role="alert" className="danger mt-3">
                {error}
              </p>
            )}
            <div className="row foot">
              <Button
                variant="secondary"
                type="button"
                className="flex-1"
                disabled={busy}
                onClick={() => void dismiss()}
              >
                Cancel
              </Button>
              <Button type="submit" className="flex-1" loading={busy}>
                Add task
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}
