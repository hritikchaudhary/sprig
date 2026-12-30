"use client";

import { useRef, useState, useTransition } from "react";
import { Plus, Trash } from "lucide-react";
import { useGardenZone } from "@/components/GardenTime";
import { useHydrated } from "@/lib/use-hydrated";
import { gardenDate } from "@/lib/garden-time";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { createTask, deleteTask, undoTask } from "@/lib/actions/tasks";
import { clientRequestId } from "@/lib/client-request-id";
import { QuickLogTile } from "@/components/today/QuickLogTile";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import type { TaskRow } from "@/db/schema";

export function CustomTasks({
  plantId,
  plantName,
  today,
  tasks,
}: {
  plantId: string;
  plantName: string;
  today: string;
  tasks: TaskRow[];
}) {
  const zone = useGardenZone();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [active, setActive] = useState("");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(today);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const titleField = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const requestId = useRef<string | null>(null);
  const submitting = useRef(false);
  const confirm = useConfirm();

  const open = tasks.filter((t) => t.completedAt === null).sort((a, b) => a.dueAt - b.dueAt);

  const completed = tasks
    .filter((task) => task.completedAt !== null)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));

  function reopen(task: TaskRow) {
    const at = task.completedAt;
    if (pending || at === null) return;
    setActive(task.id);
    setError("");
    setStatus("");
    start(async () => {
      try {
        const result = await undoTask(task.id, at);
        if (!result.ok) setError(result.error);
        else setStatus("Reopened " + task.title + ".");
      } catch {
        setError("Could not confirm this change. Check your connection and try again.");
      } finally {
        titleField.current?.focus();
      }
    });
  }

  function edit() {
    requestId.current = null;
    setError("");
    setStatus("");
  }

  function add() {
    if (pending || submitting.current) return;
    setStatus("");
    if (!title.trim()) {
      setError("Enter a task title.");
      titleField.current?.focus();
      return;
    }
    if (!due || !dateField.current?.validity.valid) {
      setError("Choose a valid date.");
      dateField.current?.focus();
      return;
    }
    submitting.current = true;
    setActive("new");
    setError("");
    const id = (requestId.current ??= clientRequestId());
    start(async () => {
      try {
        const result = await createTask({ plantId, title, day: due, requestId: id });
        if (!result.ok) return setError(result.error);
        requestId.current = null;
        setTitle("");
        setStatus("Added " + result.data.title + " for " + gardenDate(result.data.dueAt, zone) + ".");
        titleField.current?.focus();
      } catch {
        setError("Could not verify the save. Check your connection, then retry.");
      } finally {
        submitting.current = false;
      }
    });
  }

  async function remove(task: TaskRow, trigger: HTMLButtonElement) {
    if (
      pending ||
      !(await confirm({
        trigger,
        title: "Delete " + task.title + "?",
        description: "This removes the one-off task from " + plantName + ", Today and Calendar.",
        confirmLabel: "Delete task",
        danger: true,
      }))
    )
      return;
    setActive(task.id);
    setError("");
    setStatus("");
    start(async () => {
      try {
        const result = await deleteTask(task.id);
        if (!result.ok) return setError(result.error);
        setStatus("Deleted " + task.title + ".");
        titleField.current?.focus();
      } catch {
        setError("Could not delete this task. Check your connection and retry.");
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>One-off tasks</CardTitle>
      </CardHeader>
      <CardBody className="space-y-3">
        <form
          method="post"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          noValidate
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[1fr_auto_auto]"
        >
          <label htmlFor="task-title" className="col-span-full text-sm">
            Task title
          </label>
          <Input
            ref={titleField}
            id="task-title"
            name="title"
            disabled={!hydrated}
            required
            maxLength={200}
            value={title}
            readOnly={pending && active === "new"}
            aria-invalid={!!error && !title.trim()}
            aria-describedby={error ? "task-error" : undefined}
            onChange={(e) => {
              edit();
              setTitle(e.target.value);
            }}
            placeholder="Check roots"
            className="col-span-full min-w-0 sm:col-span-1"
          />
          <Input
            ref={dateField}
            type="date"
            name="due"
            disabled={!hydrated}
            required
            value={due}
            min="0001-01-01"
            max="9999-12-31"
            readOnly={pending && active === "new"}
            aria-invalid={!!error && !due}
            aria-describedby={error ? "task-error" : undefined}
            onChange={(e) => {
              edit();
              setDue(e.target.value);
            }}
            className="min-w-0 px-3"
            aria-label="Due date"
          />
          <Button type="submit" loading={pending && active === "new"} disabled={!hydrated || pending}>
            <Plus className="size-4" /> Add task
          </Button>
        </form>
        {error && (
          <p role="alert" id="task-error" className="text-sm text-(--color-warn-500)">
            {error}
          </p>
        )}
        <p role="status" className="text-sm empty:hidden">
          {status}
        </p>
        {open.length > 0 && (
          <ul className="divide-y divide-(--color-border)">
            {open.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-3">
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-[15px] font-medium">{t.title}</p>
                  {t.body && <p className="text-sm text-(--color-ink-muted)">{t.body}</p>}
                  <p className="text-xs text-(--color-ink-muted)">{gardenDate(t.dueAt, zone)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <QuickLogTile
                    plantId={plantId}
                    plantName={plantName}
                    taskType="custom"
                    taskId={t.id}
                    scheduleId={t.id}
                    revision={null}
                    dueAt={t.dueAt}
                    label={t.title}
                  />
                  <Button
                    size="icon"
                    className="size-11"
                    variant="ghost"
                    aria-label={"Delete " + t.title}
                    disabled={pending}
                    loading={pending && active === t.id}
                    onClick={(event) => remove(t, event.currentTarget)}
                  >
                    <Trash className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {completed.length > 0 && (
          <details className="border-t border-(--color-border)">
            <summary className="cursor-pointer py-3 text-sm font-medium">
              Completed one-offs ({completed.length})
            </summary>
            <ul className="divide-y divide-(--color-border)">
              {completed.map((task, index) => (
                <li key={task.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0 wrap-anywhere text-sm">
                    <p>{task.title}</p>
                    <p className="text-xs text-(--color-ink-muted)">
                      Original due date {gardenDate(task.dueAt, zone)}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-11 shrink-0"
                    aria-label={
                      "Reopen " +
                      task.title +
                      " for " +
                      gardenDate(task.dueAt, zone) +
                      ", item " +
                      (index + 1)
                    }
                    disabled={pending}
                    loading={pending && active === task.id}
                    onClick={() => reopen(task)}
                  >
                    Reopen
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardBody>
    </Card>
  );
}
