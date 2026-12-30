import { format, parse } from "date-fns";

// Calendar input is a day in the garden's TZ, never a UTC midnight.
// New reminders use local noon. A changed date can keep an existing due time.
export function gardenDueAt(day: string, previous?: number) {
  if (typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day)) return null;
  const date = parse(day, "yyyy-MM-dd", new Date());
  if (!Number.isFinite(date.getTime()) || format(date, "yyyy-MM-dd") !== day) return null;
  if (previous == null) date.setHours(12, 0, 0, 0);
  else {
    const original = new Date(previous);
    date.setHours(
      original.getHours(),
      original.getMinutes(),
      original.getSeconds(),
      original.getMilliseconds(),
    );
  }
  return date.getTime();
}
