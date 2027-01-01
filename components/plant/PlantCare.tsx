"use client";
import { countLabel } from "@/lib/utils";
import { useGardenZone } from "@/components/GardenTime";
import { gardenDate, gardenDay } from "@/lib/garden-time";
import { useRef, useState, useTransition } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label, NativeSelect } from "@/components/ui/Field";
import { Switch, ToggleRow } from "@/components/ui/Select";
import { upsertSchedule, toggleSchedule, deleteSchedule } from "@/lib/actions/schedules";
import { ScheduleProposal } from "./ScheduleProposal";
import { CareGuides } from "@/components/plant/CareGuides";
import { useToast } from "@/components/ui/Toaster";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import type { Plant, Schedule, TaskType } from "@/db/schema";
import { intervalBounds, taskTypes } from "@/lib/intervals";
import { Trash } from "lucide-react";
import { CareIcon, taskLabels } from "@/components/today/CareKind";
import { Glyph } from "@/components/ui/Glyph";
import { TaskPlanner } from "@/components/calendar/TaskPlanner";

export function PlantCare({
  plant,
  schedules,
  today,
  aiEnabled = true,
}: {
  plant: Plant;
  today: string;
  schedules: Schedule[];
  aiEnabled?: boolean;
}) {
  const zone = useGardenZone();
  const taskSelect = useRef<HTMLSelectElement>(null);
  const scheduled = new Set(schedules.map((s) => s.taskType));
  const [newTask, setNewTask] = useState<TaskType>(
    () => taskTypes.find((type) => !scheduled.has(type)) ?? "custom",
  );
  const [newInterval, setNewInterval] = useState(() => String(Math.max(7, intervalBounds[newTask][0])));
  const [label, setLabel] = useState("");
  const [saving, save] = useTransition();
  const [error, setError] = useState("");
  const [min, max] = intervalBounds[newTask];
  const duplicate = schedules.some(
    (s) => s.taskType === newTask && (newTask !== "custom" || s.customLabel === label.trim()),
  );
  const toast = useToast();

  if (plant.archivedAt != null)
    return (
      <Card className="p-5 space-y-3">
        <CardTitle>Care schedules</CardTitle>
        <p>Restore this plant to resume care.</p>
        <ul>
          {schedules.map((schedule) => (
            <li key={schedule.id}>
              {schedule.customLabel || schedule.taskType} · every {countLabel(schedule.intervalDays, "day")}
            </li>
          ))}
        </ul>
      </Card>
    );
  return (
    <>
      <div className="between subheading">
        <h3>Care schedule</h3>
        <TaskPlanner plants={[{ id: plant.id, nickname: plant.nickname }]} date={today} fixed inline />
      </div>
      {schedules.length === 0 ? (
        <p className="muted">No schedules yet. Add a task above or a schedule below.</p>
      ) : (
        schedules.map((s) => {
          const name = s.customLabel || taskLabels[s.taskType];
          const due = gardenDay(s.nextDueAt, zone);
          const away = (Date.parse(due) - Date.parse(today)) / 86400000;
          const when =
            away === 0
              ? "Today"
              : away === 1
                ? "Tomorrow"
                : away === -1
                  ? "Yesterday"
                  : new Intl.DateTimeFormat("en", { timeZone: zone, month: "short", day: "numeric" }).format(
                      s.nextDueAt,
                    );
          return (
            <details key={s.id} className="care-editor">
              <summary className="schedule" id={"schedule-" + s.id} aria-label={"Edit " + name + " schedule"}>
                <span className={"taskicon " + s.taskType}>
                  <CareIcon type={s.taskType} size={22} />
                </span>
                <span className="grow min">
                  <span className="title">{name}</span>
                  <span className="meta">
                    {s.enabled
                      ? (s.intervalDays === 1 ? "Daily" : "Every " + countLabel(s.intervalDays, "day")) +
                        " · " +
                        when
                      : "Paused"}
                  </span>
                </span>
                <Glyph name="edit" size={18} />
              </summary>
              <ScheduleRow
                key={s.intervalDays + ":" + s.nextDueAt}
                schedule={s}
                plantId={plant.id}
                onDelete={() => taskSelect.current?.focus()}
              />
            </details>
          );
        })
      )}
      <div className="gap journal-sections">
        <Card>
          <CardHeader>
            <CardTitle>Add a schedule</CardTitle>
          </CardHeader>
          <CardBody>
            <form
              className="grid grid-cols-2 gap-3 items-end"
              onSubmit={(event) => {
                event.preventDefault();
                if (saving || duplicate) return;
                setError("");
                save(async () => {
                  try {
                    const result = await upsertSchedule({
                      plantId: plant.id,
                      taskType: newTask,
                      intervalDays: Number(newInterval),
                      customLabel: label,
                    });
                    if (!result.ok) return setError(result.error);
                    toast.success(
                      `Every ${countLabel(result.data.intervalDays, "day")} · next ${gardenDate(result.data.nextDueAt, zone)}`,
                    );
                    setLabel("");
                  } catch {
                    setError("Could not save the schedule. Try again.");
                  }
                });
              }}
            >
              <div>
                <Label htmlFor="new-task">Task</Label>
                <NativeSelect
                  ref={taskSelect}
                  id="new-task"
                  value={newTask}
                  onChange={(e) => {
                    const next = e.target.value as TaskType;
                    const [low, high] = intervalBounds[next];
                    setNewTask(next);
                    if (Number(newInterval) < low || Number(newInterval) > high)
                      setNewInterval(String(Math.max(7, low)));
                    setError("");
                  }}
                >
                  {taskTypes.map((t) => (
                    <option key={t} value={t}>
                      {t === "custom" ? "Custom" : taskLabels[t]}
                      {t !== "custom" && scheduled.has(t) ? " · Scheduled" : ""}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <Label htmlFor="new-days">Every (days)</Label>
                <Input
                  id="new-days"
                  className="h-12"
                  aria-describedby="bounds"
                  type="number"
                  required
                  min={min}
                  max={max}
                  step={1}
                  value={newInterval}
                  onChange={(e) => setNewInterval(e.target.value)}
                />
              </div>
              {newTask === "custom" && (
                <Input
                  required
                  className="col-span-2"
                  aria-label="Custom task name"
                  placeholder="Task name"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              )}
              <p className="col-span-2 text-sm" id="bounds">
                Use {min}–{max} whole days. {duplicate && "Already scheduled. Update the interval above."}
              </p>
              {error && (
                <p className="col-span-2" role="alert">
                  {error}
                </p>
              )}
              <Button className="col-span-2" type="submit" loading={saving} disabled={duplicate}>
                Add schedule
              </Button>
            </form>
          </CardBody>
        </Card>

        {aiEnabled && (
          <Card className="p-5 space-y-3">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold">AI tune-up</p>
              <p className="text-[12px] text-(--color-ink-muted)">
                Preview changes using care history, notes and up to three photos shared with your provider.
                You choose what to apply.
              </p>
            </div>
            <ScheduleProposal plantId={plant.id} />
          </Card>
        )}

        {aiEnabled && <CareGuides plantId={plant.id} />}
      </div>
    </>
  );
}

function ScheduleRow({
  onDelete,
  schedule,
  plantId,
}: {
  onDelete: () => void;
  schedule: Schedule;
  plantId: string;
}) {
  const zone = useGardenZone();
  const confirm = useConfirm();
  const toast = useToast();
  const [date, setDate] = useState("");
  const [interval, setInterval] = useState(String(schedule.intervalDays));
  const [pending, start] = useTransition();
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const name = schedule.customLabel || schedule.taskType;
  const [min, max] = intervalBounds[schedule.taskType];
  function change(kind: "delete" | "update" | "toggle") {
    if (pending) return;
    setAction(kind);
    setError("");
    start(async () => {
      try {
        const result =
          kind === "delete"
            ? await deleteSchedule(schedule.id, schedule.revision)
            : kind === "toggle"
              ? await toggleSchedule(schedule.id, !schedule.enabled, schedule.revision)
              : await upsertSchedule({
                  plantId,
                  taskType: schedule.taskType,
                  intervalDays: Number(interval),
                  nextDate: date || undefined,
                  customLabel: schedule.customLabel,
                  scheduleId: schedule.id,
                  revision: schedule.revision,
                });
        if (!result.ok) return setError(result.error);
        toast.success(kind === "delete" ? "Schedule deleted" : `${name} schedule saved`);
        if (kind === "delete") onDelete();
      } catch {
        setError("Could not update this schedule. Try again.");
      }
    });
  }
  return (
    <div className="pb-4">
      <ToggleRow
        label={<span className="capitalize">{name}</span>}
        description={`Every ${countLabel(schedule.intervalDays, "day")} · ${schedule.enabled ? "next " + gardenDate(schedule.nextDueAt, zone) : "paused"}`}
      >
        <Switch checked={!!schedule.enabled} disabled={pending} onCheckedChange={() => change("toggle")} />
      </ToggleRow>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          change("update");
        }}
      >
        <Input
          type="number"
          min={min}
          max={max}
          required
          aria-describedby={"interval-hint-" + schedule.id}
          aria-label={`${name} interval in days`}
          className="w-24"
          value={interval}
          onChange={(e) => setInterval(e.target.value)}
          disabled={pending}
        />
        <Input
          type="date"
          aria-label={`${name} next due date`}
          aria-describedby={"interval-hint-" + schedule.id}
          className="w-40 grow"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          disabled={pending}
        />
        <Button
          aria-label={`Update ${name} schedule`}
          size="sm"
          variant="secondary"
          type="submit"
          disabled={pending}
          loading={pending && action === "update"}
        >
          Update
        </Button>
        <Button
          size="sm"
          variant="danger"
          type="button"
          className="ml-auto"
          aria-label={`Delete ${name} schedule`}
          disabled={pending}
          loading={pending && action === "delete"}
          onClick={async (event) => {
            if (
              await confirm({
                trigger: event.currentTarget,
                title: `Delete ${name} schedule?`,
                description: "The plant and its history stay in your garden.",
                danger: true,
                confirmLabel: "Delete",
              })
            )
              change("delete");
          }}
        >
          <Trash className="size-4" />
        </Button>
      </form>
      <p id={"interval-hint-" + schedule.id} className="mt-1 text-xs text-(--color-ink-muted)">
        {min}–{max} whole days. Choose a next date or leave it blank to count from the last completion or
        today if never completed.
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
