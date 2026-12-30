import { it, expect } from "vitest";
import { returnPath } from "@/lib/return-path";

it("restores internal dates, tabs and search while rejecting unsafe or recursive account returns", () => {
  for (const raw of [
    "//example.test",
    "/\\example.test",
    "https://example.test",
    "/sign-in",
    "/api/export",
    "/plants/../sign-in",
    "/plants/%2f%2fexample.test",
    "/plants/123/chat",
  ])
    expect(returnPath(raw)).toBe("/");
  for (const raw of [
    "/calendar?m=2024-02&d=2024-02-29",
    "/plants/abc-12?tab=care",
    "/plants?q=fern&room=abc",
    "/settings/backup",
  ])
    expect(returnPath(raw)).toBe(raw);
});
