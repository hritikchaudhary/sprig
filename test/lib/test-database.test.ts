import { expect, it } from "vitest";
import { testDatabase } from "../../scripts/test-database.mjs";

const test = "postgres://127.0.0.1:5432/sprig_test";
it("isolates disposable integration and browser connections", () => {
  expect(testDatabase(test, "postgres://localhost/sprig_browser").href).toBe(test);
  for (const candidate of [
    undefined,
    "http://localhost/sprig_test",
    "postgres://other.invalid/sprig_test",
    "postgres://localhost/garden",
    test + "?host=other.invalid",
    test + "#garden",
  ])
    expect(() => testDatabase(candidate, undefined)).toThrow(/separate disposable/);
  expect(() => testDatabase(test, "postgres://localhost/sprig_test")).toThrow(/separate disposable/);
});
