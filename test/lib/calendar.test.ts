import { expect, it } from "vitest";
import { calendarDay, careDayLabel } from "@/lib/calendar";
import { format } from "date-fns";

it.each([
  ["2024-02", "2024-01-31", "2024-02-29"],
  ["2025-02", "2025-01-31", "2025-02-28"],
  ["2025-13", "2025-02-29", "2026-12-31"],
  ["2027-01", "2026-12-31", "2027-01-31"],
  ["2026-03", "2026-03-08", "2026-03-08"],
])("normalizes %s and %s to %s", (m, d, expected) => {
  expect(format(calendarDay({ m, d }, new Date(2026, 11, 31)), "yyyy-MM-dd")).toBe(expected);
});

it("labels work by garden days even when a 24-hour duration crosses two midnights", () => {
  const now = new Date(2024, 1, 28, 23, 59).getTime();
  expect(careDayLabel(new Date(2024, 1, 28, 1).getTime(), now)).toBe("today");
  expect(careDayLabel(new Date(2024, 1, 29, 0, 1).getTime(), now)).toBe("tomorrow");
  expect(careDayLabel(new Date(2024, 2, 1, 0, 1).getTime(), now)).toBe("in 2 days");
  expect(careDayLabel(new Date(2024, 1, 27, 23, 59).getTime(), now)).toBe("1 day overdue");
});
