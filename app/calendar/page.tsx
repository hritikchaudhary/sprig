import { endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { agenda } from "@/lib/schedule";
import { getCareActivity, getOrCreateUserSettings, listCalendarPlants, nowMs } from "@/lib/queries";
import { requireUserId } from "@/lib/tenant";
import { CalendarView } from "@/components/calendar/CalendarView";
import { TaskPlanner } from "@/components/calendar/TaskPlanner";
import { calendarDay } from "@/lib/calendar";

export const metadata = { title: "Calendar" };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; d?: string }>;
}) {
  const now = nowMs();
  const params = await searchParams;
  const focus = calendarDay(params, new Date(now));
  const month = format(focus, "yyyy-MM"),
    day = format(focus, "yyyy-MM-dd");
  if ((params.m !== undefined && params.m !== month) || (params.d !== undefined && params.d !== day)) {
    redirect(`/calendar?m=${month}&d=${day}`);
  }
  const userId = await requireUserId();
  const settings = await getOrCreateUserSettings(userId);
  const weekStartsOn = settings.weekStart === 0 ? 0 : 1;
  const start = startOfWeek(startOfMonth(focus), { weekStartsOn }).getTime();
  const end = endOfWeek(endOfMonth(focus), { weekStartsOn }).getTime();
  const containsToday = start <= now && now <= end;
  const [{ due, upcoming }, activity, garden] = await Promise.all([
    agenda(userId, now, now, end, containsToday ? undefined : start),
    getCareActivity(start, end),
    listCalendarPlants(),
  ]);
  const todayIso = format(now, "yyyy-MM-dd");
  const rooms = new Map(garden.map(({ id, room }) => [id, room ?? "Unassigned"]));
  const names = new Set<string>(),
    duplicates = new Set<string>();
  for (const plant of garden) {
    if (names.has(plant.nickname)) duplicates.add(plant.nickname);
    names.add(plant.nickname);
  }
  const choices = garden.map((plant) => ({
    id: plant.id,
    nickname: plant.nickname,
    room: duplicates.has(plant.nickname) ? rooms.get(plant.id) : undefined,
  }));
  const events = [...due, ...upcoming].map(({ plant, schedule, taskId, daysOverdue }) => ({
    plant,
    room: rooms.get(plant.id) ?? "Unassigned",
    taskType: schedule.taskType,
    label: schedule.customLabel,
    taskId,
    scheduleId: schedule.id,
    revision: schedule.revision,
    dueAt: schedule.nextDueAt,
    intervalDays: schedule.intervalDays,
    day: format(schedule.nextDueAt, "yyyy-MM-dd"),
    daysOverdue,
  }));
  return (
    <AppShell
      activeTab="calendar"
      title="Calendar"
      trailing={<TaskPlanner key={day} plants={choices} date={day < todayIso ? todayIso : day} />}
    >
      <CalendarView
        focusMonthIso={month}
        focusDayIso={day}
        gridStart={format(start, "yyyy-MM-dd")}
        gridEnd={format(end, "yyyy-MM-dd")}
        weekStartsOn={weekStartsOn}
        todayIso={todayIso}
        events={events}
        plants={choices}
        activity={activity.map((e) => ({ ...e, day: format(e.at, "yyyy-MM-dd") }))}
      />
    </AppShell>
  );
}
