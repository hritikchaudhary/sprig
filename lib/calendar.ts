import { differenceInCalendarDays, format, parse, getDaysInMonth, setDate } from "date-fns";

export function calendarDay(params: { m?: string; d?: string }, today: Date) {
  function valid(value: unknown, pattern: string) {
    if (typeof value !== "string") return;
    const date = parse(value, pattern, today);
    if (Number.isFinite(date.getTime()) && format(date, pattern) === value) return date;
  }
  const day = valid(params.d, "yyyy-MM-dd") ?? today;
  const month = valid(params.m, "yyyy-MM");
  return month ? setDate(month, Math.min(day.getDate(), getDaysInMonth(month))) : day;
}

// Server-rendered care summaries follow the garden's TZ, including through
// short or long days. Reminder delivery still compares the exact instant.
export function careDayLabel(due: number, now = Date.now()) {
  const days = differenceInCalendarDays(due, now);
  if (days < 0) return days === -1 ? "1 day overdue" : `${-days} days overdue`;
  if (days === 0) return "today";
  return days === 1 ? "tomorrow" : `in ${days} days`;
}
