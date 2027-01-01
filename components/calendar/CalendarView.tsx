"use client";
import { addDays, addMonths, format, isSameDay, isSameMonth, parse } from "date-fns";
import { useLayoutEffect, useMemo, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Glyph } from "@/components/ui/Glyph";
import { Activity } from "@/components/today/Activity";
import { CareRows } from "@/components/today/CareRows";
import { CareRow } from "@/components/today/CareRow";
import type { CareTarget } from "@/components/today/QuickLogTile";
import type { PhotoPlant } from "@/components/plant/PlantPhoto";
import type { CareActivity } from "@/lib/queries";
import { TaskPlanner } from "./TaskPlanner";

type Event = Omit<CareTarget, "plantId" | "plantName" | "cover"> & {
  plant: PhotoPlant;
  room: string;
  day: string;
  daysOverdue: number;
};
type Props = {
  focusMonthIso: string;
  focusDayIso: string;
  gridStart: string;
  gridEnd: string;
  todayIso: string;
  weekStartsOn: 0 | 1;
  events: Event[];
  plants: { id: string; nickname: string; room?: string }[];
  activity: (CareActivity & { day: string })[];
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarView({
  focusMonthIso,
  focusDayIso,
  gridStart,
  gridEnd,
  weekStartsOn,
  todayIso,
  events,
  plants,
  activity,
}: Props) {
  const router = useRouter();
  const monthDate = parse(focusMonthIso, "yyyy-MM", new Date());
  const focusDayDate = parse(focusDayIso, "yyyy-MM-dd", new Date());
  const todayDate = parse(todayIso, "yyyy-MM-dd", new Date());

  // Build the day cells
  const days = useMemo(() => {
    const out: number[] = [];
    let cursor = new Date(gridStart + "T12:00:00").getTime();
    const gridEndMs = new Date(gridEnd + "T12:00:00").getTime();
    while (cursor <= gridEndMs) {
      out.push(cursor);
      cursor = addDays(new Date(cursor), 1).getTime();
    }
    return out;
  }, [gridStart, gridEnd]);

  // Index events by ISO date
  const byDay = useMemo(() => {
    const map = new Map<string, Event[]>();
    for (const e of events) {
      const key = e.day;
      const list = map.get(key) ?? [];
      list.push(e);
      map.set(key, list);
    }
    // Keep the actual overdue date browsable and also include outstanding
    // work on Today. No future recurrence is invented.
    map.set(
      todayIso,
      events.filter((e) => e.day <= todayIso),
    );
    return map;
  }, [events, todayIso]);

  const focusDayEvents = byDay.get(focusDayIso) ?? [];

  const grid = useRef<HTMLDivElement>(null);
  const [pending, navigate] = useTransition();
  // More than one key can arrive before the requested month has streamed in.
  const destination = useRef<Date | null>(null);
  const restore = useRef(false);
  // Keep focus and the selected cell in sync before another key can arrive.
  useLayoutEffect(() => {
    if (pending) return;
    destination.current = null;
    if (!restore.current) return;
    restore.current = false;
    if (document.activeElement === document.body || grid.current?.contains(document.activeElement))
      grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
  }, [focusDayIso, pending]);

  function goMonth(delta: -1 | 1) {
    selectDay(addMonths(destination.current ?? focusDayDate, delta));
  }
  function selectDay(d: Date, keyboard = false) {
    if (d.getFullYear() < 1 || d.getFullYear() > 9999) return;
    destination.current = d;
    restore.current = keyboard;
    navigate(() =>
      router.push(`/calendar?m=${format(d, "yyyy-MM")}&d=${format(d, "yyyy-MM-dd")}`, { scroll: false }),
    );
  }

  const recorded = new Map<string, number>();
  for (const log of activity) recorded.set(log.day, 1 + (recorded.get(log.day) ?? 0));
  const history = activity.filter((e) => e.day === focusDayIso);
  const isToday = focusDayIso === todayIso;
  const past = focusDayIso < todayIso;
  const weekday = isToday
    ? "Today"
    : isSameDay(focusDayDate, addDays(todayDate, 1))
      ? "Tomorrow"
      : format(focusDayDate, "EEEE");

  return (
    <div className="calendargrid">
      <section className="monthpanel" aria-label="Calendar month">
        <div className="between">
          <h2 aria-live="polite">{format(monthDate, "MMMM yyyy")}</h2>
          <div className="row paging">
            <button type="button" className="pill" onClick={() => selectDay(todayDate)}>
              Today
            </button>
            <button type="button" aria-label="Previous month" className="icon" onClick={() => goMonth(-1)}>
              <Glyph name="left" />
            </button>
            <button type="button" aria-label="Next month" className="icon" onClick={() => goMonth(1)}>
              <Glyph name="right" />
            </button>
          </div>
        </div>
        <div className="month" role="grid" ref={grid} aria-label="Choose a date" aria-busy={pending}>
          <div role="row">
            {(weekStartsOn ? WEEKDAYS : ["Sun", ...WEEKDAYS.slice(0, 6)]).map((name) => (
              <small key={name} role="columnheader">
                {name}
              </small>
            ))}
          </div>
          {Array.from({ length: days.length / 7 }, (_, week) => (
            <div role="row" key={days[week * 7]}>
              {days.slice(week * 7, week * 7 + 7).map((d) => {
                const date = new Date(d);
                const iso = format(date, "yyyy-MM-dd");
                const dayEvents = byDay.get(iso) ?? [];
                const selected = iso === focusDayIso;
                const overdue = dayEvents.some((e) => e.daysOverdue > 0);
                const completed = recorded.get(iso) ?? 0;
                const label = `${format(date, "EEEE, MMMM d, yyyy")}, ${dayEvents.length} ${dayEvents.length === 1 ? "task" : "tasks"}${overdue ? ", overdue" : ""}${completed ? ", " + completed + " recorded" : ""}`;
                return (
                  <div key={iso} role="gridcell" aria-selected={selected}>
                    <button
                      type="button"
                      className={isSameMonth(date, monthDate) ? "day" : "day other"}
                      title={label}
                      aria-label={label}
                      aria-current={iso === todayIso ? "date" : undefined}
                      aria-pressed={selected}
                      tabIndex={selected ? 0 : -1}
                      onKeyDown={(event) => {
                        const from = destination.current ?? date;
                        const offset = (from.getDay() + 7 - weekStartsOn) % 7;
                        const delta: Record<string, number> = {
                          ArrowLeft: -1,
                          ArrowRight: 1,
                          ArrowUp: -7,
                          ArrowDown: 7,
                          Home: -offset,
                          End: 6 - offset,
                        };
                        const day =
                          event.key === "PageUp"
                            ? addMonths(from, -1)
                            : event.key === "PageDown"
                              ? addMonths(from, 1)
                              : Object.hasOwn(delta, event.key)
                                ? addDays(from, delta[event.key])
                                : null;
                        if (!day) return;
                        event.preventDefault();
                        if (isSameDay(day, from)) return;
                        selectDay(day, true);
                      }}
                      onClick={(e) => selectDay(date, e.detail === 0)}
                    >
                      <span>{date.getDate()}</span>
                      <span className="marks" aria-hidden>
                        {overdue && iso !== todayIso ? (
                          <span className="late-count">
                            ! {dayEvents.length > 99 ? "99+" : dayEvents.length}
                          </span>
                        ) : dayEvents.length ? (
                          dayEvents
                            .slice(0, 3)
                            .map((e) => <i key={e.scheduleId} className={`dot ${e.taskType}`} />)
                        ) : completed ? (
                          <Glyph name="check" size={13} />
                        ) : null}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <p className="meta caltip">
          <Glyph name="calendar" size={17} /> Dots show scheduled tasks. Overdue care stays on Today.
        </p>
      </section>
      <section className="agenda" aria-busy={pending}>
        <span className="meta" aria-hidden>
          {weekday}
        </span>
        <h2 id="caretitle" tabIndex={-1} aria-live="polite">
          <span className="sr-only">{weekday}, </span>
          {format(focusDayDate, "MMMM d")}
        </h2>
        <div className="split" />
        {focusDayEvents.length ? (
          <CareRows label="Open tasks">
            {focusDayEvents.map(({ day, daysOverdue, ...event }) => (
              <CareRow
                key={event.scheduleId}
                {...event}
                date={day}
                overdue={
                  daysOverdue > 0 ? `${daysOverdue} day${daysOverdue === 1 ? "" : "s"} overdue` : undefined
                }
              />
            ))}
          </CareRows>
        ) : (
          <div className="empty">
            <Glyph name="calendar" size={32} />
            <h3>{past ? (history.length ? "No open tasks" : "No recorded tasks") : "A free day"}</h3>
            <p>{past ? "No open reminders for this date." : "Nothing scheduled for this date."}</p>
            {!past && <TaskPlanner inline key={focusDayIso} plants={plants} date={focusDayIso} />}
          </div>
        )}
        <Activity items={history} today={isToday} />
        <p className="calendar-scope">
          Next due dates and open one-offs only. A check means recorded activity.
        </p>
      </section>
    </div>
  );
}
