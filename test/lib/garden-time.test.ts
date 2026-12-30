import { describe, it, expect } from "vitest";
import { gardenDay, gardenTimestamp } from "@/lib/garden-time";

describe("garden civil dates", () => {
  it("uses the configured zone at midnight, regardless of where the page opens", () => {
    const t = Date.parse("2024-03-01T00:01:00Z");
    expect(gardenDay(t, "America/Los_Angeles")).toBe("2024-02-29");
    expect(gardenDay(t, "Asia/Kolkata")).toBe("2024-03-01");
    expect(gardenTimestamp(t, "UTC")).toBe("Mar 1, 2024 · 00:01");
  });
  it("adds days across winter, summer and year changes", () => {
    expect(gardenDay(Date.parse("2024-03-10T04:55:00Z"), "America/New_York", 1)).toBe("2024-03-10");
    expect(gardenDay(Date.parse("2024-11-03T04:01:00Z"), "America/New_York", 1)).toBe("2024-11-04");
    expect(gardenDay(Date.parse("2024-12-31T23:59:00Z"), "UTC", 1)).toBe("2025-01-01");
  });
});
