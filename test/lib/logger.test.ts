import { afterEach, expect, it, vi } from "vitest";
import { captureError, logger } from "@/lib/logger";

afterEach(() => {
  vi.restoreAllMocks();
});

it("logs actionable location and known failure classes without error text, identifiers or secrets", () => {
  const report = vi.spyOn(logger, "error").mockImplementation(() => {});
  const secret = crypto.randomUUID();
  const upstream = Object.assign(new Error(secret), {
    name: secret,
    code: "ECONNREFUSED",
    cause: new Error(secret),
  });
  const context = {
    scope: "weather",
    phase: "tick",
    status: 502,
    headers: secret,
    userId: secret,
    path: "/users/" + secret,
  };
  captureError(upstream, context);
  captureError(secret, { scope: "audit" });
  expect(report).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(report.mock.calls)).not.toContain(secret);
  expect(report.mock.calls[0][0]).toMatchObject({
    scope: "weather",
    phase: "tick",
    status: 502,
    code: "ECONNREFUSED",
  });
});

it("keeps database failure codes but discards query text and unknown provider codes", () => {
  const report = vi.spyOn(logger, "error").mockImplementation(() => {});
  const body = crypto.randomUUID();
  captureError(new Error(body, { cause: { code: "23505", detail: body } }), {
    scope: "instrumentation",
    phase: "migration",
  });
  captureError({ code: body }, { scope: "push.subscribe" });
  expect(report.mock.calls[0][0]).toMatchObject({ code: "23505" });
  expect(JSON.stringify(report.mock.calls)).not.toContain(body);
});
