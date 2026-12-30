import { describe, expect, it, vi, beforeEach } from "vitest";

// lib/schedule imports "@/lib/db" at module load (opens the pool) and pulls in
// weather helpers. We only exercise the pure helpers here, so stub the DB to
// avoid import-time side effects.
vi.mock("@/lib/db", () => ({ unscopedDb: {} }));

import { clampInterval, seasonalMultiplier, computeHealthScore } from "@/lib/schedule";

describe("clampInterval", () => {
  it("keeps an in-range value untouched (water)", () => {
    expect(clampInterval(30, "water")).toBe(30);
  });

  it("clamps below the per-type minimum up to min (water min = 1)", () => {
    expect(clampInterval(0, "water")).toBe(1);
    expect(clampInterval(-50, "water")).toBe(1);
  });

  it("clamps above the per-type maximum down to max (water max = 365)", () => {
    expect(clampInterval(10_000, "water")).toBe(365);
  });

  it("applies the wide repot bounds (90..3650)", () => {
    expect(clampInterval(10, "repot")).toBe(90); // below min
    expect(clampInterval(500, "repot")).toBe(500); // in range
    expect(clampInterval(99_999, "repot")).toBe(3650); // above max
  });

  it("applies distinct bounds per task type", () => {
    // fertilize: 7..365
    expect(clampInterval(1, "fertilize")).toBe(7);
    // mist: 1..60
    expect(clampInterval(120, "mist")).toBe(60);
    // dust: 3..180
    expect(clampInterval(1, "dust")).toBe(3);
    // custom: 1..3650
    expect(clampInterval(2_000, "custom")).toBe(2_000);
  });

  it("returns the minimum when the interval is NaN", () => {
    expect(clampInterval(Number.NaN, "water")).toBe(1);
    expect(clampInterval(Number.NaN, "repot")).toBe(90);
    expect(clampInterval(Number.NaN, "fertilize")).toBe(7);
  });

  it("rounds fractional intervals before clamping", () => {
    expect(clampInterval(29.4, "water")).toBe(29);
    expect(clampInterval(29.6, "water")).toBe(30);
    // rounds first, so 0.4 -> 0 -> clamped to min 1
    expect(clampInterval(0.4, "water")).toBe(1);
  });
});

describe("seasonalMultiplier", () => {
  const NORTH_LAT = 12.97; // Bengaluru (northern hemisphere)
  const SOUTH_LAT = -33.86; // Sydney (southern hemisphere)

  const jan = new Date(2026, 0, 15); // northern winter
  const july = new Date(2026, 6, 15); // northern peak summer
  const april = new Date(2026, 3, 15); // shoulder month, no special factor

  it("lengthens watering interval in northern winter", () => {
    expect(seasonalMultiplier(jan, "water", NORTH_LAT)).toBe(1.4);
  });

  it("shortens watering interval in northern peak summer", () => {
    expect(seasonalMultiplier(july, "water", NORTH_LAT)).toBe(0.85);
  });

  it("flips the season for the southern hemisphere (negative latitude)", () => {
    // Northern July date is southern winter -> water factor 1.4
    expect(seasonalMultiplier(july, "water", SOUTH_LAT)).toBe(1.4);
    // Northern January date is southern peak summer -> water factor 0.85
    expect(seasonalMultiplier(jan, "water", SOUTH_LAT)).toBe(0.85);
  });

  it("applies fertilize-specific winter/summer factors", () => {
    expect(seasonalMultiplier(jan, "fertilize", NORTH_LAT)).toBe(2.0);
    expect(seasonalMultiplier(july, "fertilize", NORTH_LAT)).toBe(0.9);
  });

  it("mists more in winter (factor < 1)", () => {
    expect(seasonalMultiplier(jan, "mist", NORTH_LAT)).toBe(0.8);
  });

  it("returns the neutral multiplier 1.0 outside special windows", () => {
    expect(seasonalMultiplier(april, "water", NORTH_LAT)).toBe(1.0);
    // task type with no seasonal handling
    expect(seasonalMultiplier(jan, "repot", NORTH_LAT)).toBe(1.0);
    expect(seasonalMultiplier(july, "mist", NORTH_LAT)).toBe(1.0);
  });
});

describe("computeHealthScore", () => {
  // computeHealthScore reads from db.select()...; we control its two queries
  // (schedules, then careLog) by returning queued result sets in order.
  const responses: unknown[][] = [];

  beforeEach(async () => {
    responses.length = 0;
    const mod = await import("@/lib/db");
    // Build a thenable query chain that resolves to the next queued response.
    const makeChain = () => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "from", "where", "orderBy"]) {
        chain[m] = vi.fn(() => chain);
      }
      // Awaiting the chain resolves to the next queued result set.
      (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
        resolve(responses.shift() ?? []);
      return chain;
    };
    (mod.unscopedDb as unknown as Record<string, unknown>).select = vi.fn(() => makeChain());
  });

  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  it("returns a perfect 100 with no overdue schedules and no skips", async () => {
    responses.push([{ nextDueAt: now + 5 * DAY }]); // not overdue
    responses.push([]); // no care log
    expect(await computeHealthScore("p1","owner")).toBe(100);
  });

  it("subtracts for overdue schedules but never goes below 0", async () => {
    // Hugely overdue schedule; per-schedule subtraction caps at 20 each.
    responses.push([
      { nextDueAt: now - 1000 * DAY },
      { nextDueAt: now - 1000 * DAY },
      { nextDueAt: now - 1000 * DAY },
      { nextDueAt: now - 1000 * DAY },
      { nextDueAt: now - 1000 * DAY },
      { nextDueAt: now - 1000 * DAY },
    ]);
    responses.push([]);
    // 6 * 20 = 120 subtracted, floored at 0.
    expect(await computeHealthScore("p1","owner")).toBe(0);
  });

  it("caps a single overdue schedule's penalty at 20", async () => {
    responses.push([{ nextDueAt: now - 50 * DAY }]); // 50*2 = 100, capped at 20
    responses.push([]);
    expect(await computeHealthScore("p1","owner")).toBe(80);
  });

  it("subtracts for skips, capping the skip penalty at 20", async () => {
    responses.push([{ nextDueAt: now + 5 * DAY }]); // no overdue
    responses.push([
      { action: "skip" },
      { action: "skip" },
      { action: "skip" },
      { action: "skip" },
      { action: "skip" },
      { action: "skip" },
      { action: "skip" }, // 7 skips * 2 = 14, but cap is 20 so all count
      { action: "water" }, // non-skip ignored
    ]);
    // 7 skips * 2 = 14 -> 100 - 14 = 86
    expect(await computeHealthScore("p1","owner")).toBe(86);
  });

  it("caps the skip penalty at 20 for many skips", async () => {
    responses.push([{ nextDueAt: now + 5 * DAY }]);
    const log = Array.from({ length: 30 }, () => ({ action: "skip" }));
    responses.push(log);
    // 30*2 = 60 but capped at 20 -> 80
    expect(await computeHealthScore("p1","owner")).toBe(80);
  });
});
