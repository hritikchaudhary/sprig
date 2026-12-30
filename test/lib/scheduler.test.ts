import { describe, expect, it, vi } from "vitest";

// lib/scheduler (and its transitive import lib/schedule) open the Postgres client at
// import time. Stub the DB so we can import and exercise the pure inQuietHours
// helper without side effects.
vi.mock("@/lib/db", () => ({ unscopedDb: {} }));

import { inQuietHours, scheduledMinute } from "@/lib/scheduler";

// Helper: build a Date with a specific local hour/minute. inQuietHours reads
// now.getHours()/getMinutes(), so the calendar day is irrelevant.
function at(hour: number, minute = 0): Date {
  return new Date(2026, 5, 1, hour, minute, 0, 0);
}

describe("inQuietHours — wrap-around-midnight window (22:00 -> 07:00)", () => {
  const start = "22:00";
  const end = "07:00";

  it("is quiet late at night (after start)", () => {
    expect(inQuietHours(start, end, at(22, 0))).toBe(true);
    expect(inQuietHours(start, end, at(23, 30))).toBe(true);
  });

  it("is quiet in the early morning (before end)", () => {
    expect(inQuietHours(start, end, at(0, 1))).toBe(true);
    expect(inQuietHours(start, end, at(6, 59))).toBe(true);
  });

  it("is NOT quiet exactly at the end boundary (07:00)", () => {
    expect(inQuietHours(start, end, at(7, 0))).toBe(false);
  });

  it("is NOT quiet during the day", () => {
    expect(inQuietHours(start, end, at(12, 0))).toBe(false);
    expect(inQuietHours(start, end, at(21, 59))).toBe(false);
  });
});

describe("inQuietHours — non-wrapping window (09:00 -> 17:00)", () => {
  const start = "09:00";
  const end = "17:00";

  it("is quiet inside the window", () => {
    expect(inQuietHours(start, end, at(9, 0))).toBe(true); // inclusive start
    expect(inQuietHours(start, end, at(12, 30))).toBe(true);
    expect(inQuietHours(start, end, at(16, 59))).toBe(true);
  });

  it("is NOT quiet at the exclusive end boundary (17:00)", () => {
    expect(inQuietHours(start, end, at(17, 0))).toBe(false);
  });

  it("is NOT quiet before the start or after the end", () => {
    expect(inQuietHours(start, end, at(8, 59))).toBe(false);
    expect(inQuietHours(start, end, at(23, 0))).toBe(false);
  });
});

describe("inQuietHours — start == end edge", () => {
  it("treats an empty/zero-width window as never quiet", () => {
    // start === end -> the function short-circuits to false.
    expect(inQuietHours("08:00", "08:00", at(8, 0))).toBe(false);
    expect(inQuietHours("08:00", "08:00", at(8, 30))).toBe(false);
    expect(inQuietHours("00:00", "00:00", at(0, 0))).toBe(false);
  });
});

describe("inQuietHours — minute precision", () => {
  it("respects minutes on the wrap-around window (22:30 -> 06:15)", () => {
    expect(inQuietHours("22:30", "06:15", at(22, 29))).toBe(false);
    expect(inQuietHours("22:30", "06:15", at(22, 30))).toBe(true);
    expect(inQuietHours("22:30", "06:15", at(6, 14))).toBe(true);
    expect(inQuietHours("22:30", "06:15", at(6, 15))).toBe(false);
  });
});

describe("15 minute scheduler", () => {
  it("runs non-quarter times once, on the next tick", () => {
    expect(scheduledMinute("08:07", at(8, 0))).toBeNull();
    expect(scheduledMinute("08:07", at(8, 15))).toEqual(at(8, 7));
    expect(scheduledMinute("08:07", at(8, 30))).toBeNull();
    expect(scheduledMinute("08:00", at(8, 15))).toBeNull();
    expect(scheduledMinute("08:00", at(8, 0))).toEqual(at(8, 0));
  });
  it("uses the scheduled day across midnight", () => {
    expect(scheduledMinute("23:58", at(0, 0))).toEqual(new Date(2026, 4, 31, 23, 58));
    expect(scheduledMinute("24:00", at(0, 0))).toBeNull();
  });
});
