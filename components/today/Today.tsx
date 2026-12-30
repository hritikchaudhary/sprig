import Image from "next/image";
import Link from "next/link";
import { addDays, endOfDay, format, startOfDay } from "date-fns";
import { CloudRain, Snowflake } from "lucide-react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Glyph } from "@/components/ui/Glyph";
import { PlantPhoto } from "@/components/plant/PlantPhoto";
import { ensureSettings } from "@/lib/actions/settings";
import { getOutdoorAlerts } from "@/lib/actions/outdoor";
import { getCareActivity, getTodayData, listPlants, nowMs } from "@/lib/queries";
import { getCurrentUser } from "@/lib/tenant";
import { isSingleUser } from "@/lib/mode";
import { careDayLabel } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import stillLife from "@/app/images/still-life.webp";
import { CareRows } from "./CareRows";
import { CareRow } from "./CareRow";
import { Activity } from "./Activity";
import { ComingUp, type PreviewDay } from "./ComingUp";

function Welcome({ now, name, message }: { now: number; name?: string; message: string }) {
  const hour = new Date(now).getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <div className="welcome">
      <div className="intro">
        <div className="row date">
          <Glyph name="sun" size={23} fill="#f7bb41" stroke="#cb841e" />
          <time dateTime={format(now, "yyyy-MM-dd")}>{format(now, "EEEE, MMMM d")}</time>
        </div>
        <h1>
          {name ? (
            <>
              <span className="sr-only">Today · </span>
              {greeting}, <em>{name}</em>
            </>
          ) : (
            "Today"
          )}
        </h1>
        <p>{message}</p>
      </div>
      <div className="art" aria-hidden>
        {/* Remove only white paper in dark mode. Restrict the filter to the
          illustration bounds so its transparent margins never paint black. */}
        <svg width="0" height="0" className="absolute">
          <defs>
            <filter id="art-ink" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 -3 -3 -3 8.55 0" />
            </filter>
          </defs>
        </svg>
        <Image alt="" src={stillLife} preload unoptimized />
      </div>
    </div>
  );
}

function count(n: number, label: string) {
  return `${n} ${label}${n === 1 ? "" : "s"}`;
}

export async function Today() {
  const settings = await ensureSettings();
  if (!settings.onboardedAt) redirect("/onboarding");
  const now = nowMs();
  const [{ due, upcoming }, garden, activity, user, alerts] = await Promise.all([
    getTodayData(now),
    listPlants({ sort: "recent" }),
    getCareActivity(startOfDay(now).getTime(), endOfDay(now).getTime()),
    getCurrentUser(),
    getOutdoorAlerts(),
  ]);
  const first = user?.name?.trim().split(/\s+/)[0];
  const name = isSingleUser() && user?.name === "Owner" ? undefined : first;
  const rooms = new Map(garden.map((row) => [row.plant.id, row.room?.name ?? "Unassigned"]));
  const scheduled = garden.some((r) => r.care.nextDueAt != null);
  const total = due.length + activity.length;
  const progressLabel = `${activity.length} of ${total} ${activity.some((e) => e.action !== "done") ? "handled" : "done"}`;
  const overdue = due.filter((d) => d.daysOverdue > 0).length;
  const plantCount = new Set(due.map((d) => d.plant.id)).size;
  const message = !garden.length
    ? "Start with a plant you love."
    : due.length
      ? `You have ${count(due.length, "task")} across ${count(plantCount, "plant")} today.`
      : total
        ? "Your plants are all set for today."
        : "Enjoy a quiet day in the garden.";
  const days: PreviewDay[] = Array.from({ length: 8 }, (_, i) => {
    const date = addDays(now, i);
    return {
      date: format(date, "yyyy-MM-dd"),
      name: format(date, "EEEE, MMMM d"),
      weekday: format(date, "EEEE").slice(0, 2),
      label: (i === 1 ? "Tomorrow" : format(date, "EEEE")) + " · " + format(date, "MMM d"),
      relative: careDayLabel(date.getTime(), now),
      items: [],
    };
  });
  const byDate = new Map(days.map((day) => [day.date, day]));
  for (const { plant, schedule } of upcoming) {
    const day = byDate.get(format(schedule.nextDueAt, "yyyy-MM-dd"));
    day?.items.push({
      id: schedule.id,
      type: schedule.taskType,
      label: schedule.customLabel,
      plant,
      room: rooms.get(plant.id) ?? "Unassigned",
    });
  }
  const primary = !due.length && !activity.length && !!upcoming.length;

  return (
    <AppShell activeTab="today">
      <Welcome now={now} name={name} message={message} />
      {alerts.length > 0 && (
        <div className="mb-4 space-y-2">
          {alerts.map((a, i) => (
            <div
              key={i}
              className={cn(
                "flex items-center gap-2 rounded-(--radius-md) px-3 py-2.5 text-[13px]",
                a.kind === "frost"
                  ? "bg-[color-mix(in_oklab,var(--color-warn-500)_13%,transparent)]"
                  : "bg-(--color-surface-2) hairline",
              )}
            >
              {a.kind === "frost" ? (
                <Snowflake className="h-4 w-4 shrink-0 text-(--color-warn-600)" aria-hidden />
              ) : (
                <CloudRain className="h-4 w-4 shrink-0" aria-hidden />
              )}
              <span>{a.message}</span>
            </div>
          ))}
        </div>
      )}
      <div className={cn("dashboard", primary && "quiet-day")}>
        {primary && <ComingUp key={days[0].date} days={days} count={0} primary />}
        <div>
          <div className="between dashheading">
            <h2 id="caretitle" tabIndex={-1}>
              Today’s care
            </h2>
            {total > 0 && (
              <span
                className="row progress"
                role="progressbar"
                aria-label="Today’s care progress"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={activity.length}
                aria-valuetext={progressLabel}
              >
                <svg viewBox="0 0 24 24" aria-hidden>
                  <circle fill="none" stroke="var(--line)" strokeWidth={3} cx={12} cy={12} r={9.5} />
                  <circle
                    className="arc"
                    fill="none"
                    strokeLinecap="round"
                    strokeWidth={3}
                    cx={12}
                    cy={12}
                    r={9.5}
                    pathLength={100}
                    strokeDasharray={100}
                    strokeDashoffset={(100 * due.length) / total}
                  />
                </svg>
                {progressLabel}
              </span>
            )}
          </div>
          {overdue > 0 && <p className="sr-only">{overdue} overdue</p>}
          {due.length ? (
            <CareRows label="Due today">
              {due.map(({ plant, schedule, taskId, daysOverdue }) => (
                <CareRow
                  key={schedule.id}
                  plant={plant}
                  room={rooms.get(plant.id) ?? "Unassigned"}
                  date={format(schedule.nextDueAt, "MMM d")}
                  overdue={daysOverdue ? count(daysOverdue, "day") + " overdue" : undefined}
                  taskType={schedule.taskType}
                  scheduleId={schedule.id}
                  taskId={taskId}
                  label={schedule.customLabel}
                  intervalDays={schedule.intervalDays}
                  dueAt={schedule.nextDueAt}
                  revision={schedule.revision}
                />
              ))}
            </CareRows>
          ) : (
            <Empty
              icon={<Glyph name={garden.length ? "done" : "garden"} size={32} />}
              title={
                !garden.length
                  ? "Start your garden"
                  : scheduled || activity.length
                    ? "Nothing due today"
                    : "Set a schedule"
              }
              message={
                !garden.length
                  ? "Add a plant to start tracking care."
                  : activity.length
                    ? "Every task has been taken care of."
                    : !scheduled
                      ? "Choose a plant and add recurring care."
                      : upcoming.length
                        ? "Your next tasks are coming up."
                        : "No tasks are due in the next seven days."
              }
              action={
                <Button asChild>
                  <Link
                    href={
                      !garden.length
                        ? "/plants/new"
                        : !scheduled && garden.length === 1
                          ? `/plants/${garden[0].plant.id}?tab=care`
                          : "/plants"
                    }
                  >
                    {!garden.length
                      ? "Add your first plant"
                      : scheduled
                        ? "Visit your garden"
                        : "Set a schedule"}
                  </Link>
                </Button>
              }
            />
          )}
          <Activity items={activity} collapsible />
        </div>
        {!primary && !!garden.length && (
          <ComingUp key={days[0].date} days={days} count={due.length} primary={false} />
        )}
      </div>
      {!!garden.length && (
        <section className="feature">
          <div className="between">
            <h2>My garden</h2>
            <Link href="/plants" className="link">
              View all {count(garden.length, "plant")}
            </Link>
          </div>
          <div className="rack">
            {garden.slice(0, 5).map(({ plant }) => (
              <Link href={`/plants/${plant.id}`} key={plant.id}>
                <PlantPhoto plant={plant} size="card" />
                <span className="title ellipsis">{plant.nickname}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </AppShell>
  );
}
