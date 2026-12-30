import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  isSameOriginRequest,
  signActionToken,
  verifyActionToken,
  verifySharedSecret,
} from "@/lib/authGuard";

// Action tokens are HMAC'd with PLANTS_SHARED_SECRET (read at call time).
const PREV = process.env.PLANTS_SHARED_SECRET;
beforeAll(() => {
  process.env.PLANTS_SHARED_SECRET = "test-shared-secret-äöü-1234567890";
});
afterAll(() => {
  if (PREV === undefined) delete process.env.PLANTS_SHARED_SECRET;
  else process.env.PLANTS_SHARED_SECRET = PREV;
});

describe("action token — sign / verify", () => {
  it("treats an optional blank signing secret as unconfigured", () => {
    const saved = process.env.PLANTS_SHARED_SECRET;
    try {
      process.env.PLANTS_SHARED_SECRET = "  ";
      const token = signActionToken({ userId: "owner", plantId: "plant", taskType: "water", days: 1 });
      expect(token === null).toBe(true);
    } finally {
      process.env.PLANTS_SHARED_SECRET = saved;
    }
  });

  it("round-trips userId so the snooze endpoint can scope by tenant", () => {
    const token = signActionToken({
      userId: "user_A",
      plantId: "plant_1",
      taskType: "water",
      days: 3,
    });
    expect(token).toBeTruthy();
    const claims = verifyActionToken(token!);
    expect(claims).toEqual({
      userId: "user_A",
      plantId: "plant_1",
      taskType: "water",
      days: 3,
    });
  });

  it("still validates a legacy token minted without a userId", () => {
    const token = signActionToken({
      plantId: "plant_1",
      taskType: "water",
      days: 1,
    });
    const claims = verifyActionToken(token!);
    expect(claims).toMatchObject({ plantId: "plant_1", taskType: "water", days: 1 });
    expect(claims?.userId).toBeUndefined();
  });

  it("rejects a tampered body (signature mismatch)", () => {
    const token = signActionToken({
      userId: "user_A",
      plantId: "plant_1",
      taskType: "water",
      days: 1,
    })!;
    const sig = token.split(".")[1];
    // Re-encode the body claiming a different tenant; the original signature
    // can no longer match, so verification must fail closed.
    const forgedBody = Buffer.from(
      JSON.stringify({
        plantId: "plant_1",
        taskType: "water",
        days: 1,
        userId: "user_B",
        exp: Date.now() + 60_000,
      }),
      "utf8",
    ).toString("base64url");
    expect(verifyActionToken(`${forgedBody}.${sig}`)).toBeNull();
  });

  it("rejects expired tokens", () => {
    const token = signActionToken(
      { userId: "u", plantId: "p", taskType: "water", days: 1 },
      -1_000, // already expired
    )!;
    expect(verifyActionToken(token)).toBeNull();
  });

  it("rejects out-of-range / non-integer days", () => {
    for (const days of [0, -1, 366, 1.5]) {
      const token = signActionToken({ plantId: "p", taskType: "water", days })!;
      expect(verifyActionToken(token)).toBeNull();
    }
  });

  it("returns null when no secret is configured", () => {
    const saved = process.env.PLANTS_SHARED_SECRET;
    delete process.env.PLANTS_SHARED_SECRET;
    try {
      expect(signActionToken({ plantId: "p", taskType: "water", days: 1 })).toBeNull();
      expect(verifyActionToken("anything.sig")).toBeNull();
    } finally {
      process.env.PLANTS_SHARED_SECRET = saved;
    }
  });
});

// verifySharedSecret gates every /api/cron/* route (tick, snooze). It is the
// server-to-server auth boundary, so it must fail CLOSED on every wrong path.
describe("verifySharedSecret — cron route gate", () => {
  // Read lazily inside each test: the top-level beforeAll that sets the env var
  // runs after this describe body is evaluated during collection.
  const secret = () => process.env.PLANTS_SHARED_SECRET!;
  const reqWith = (headers: Record<string, string> = {}) =>
    new Request("https://app.test/api/cron/tick", { headers });

  it("accepts the exact matching secret", () => {
    expect(verifySharedSecret(reqWith({ "x-shared-secret": secret() }))).toBe(true);
  });

  it("rejects a missing header (fail closed)", () => {
    expect(verifySharedSecret(reqWith())).toBe(false);
  });

  it("rejects a wrong secret of equal length", () => {
    const wrong = "x".repeat(secret().length);
    expect(verifySharedSecret(reqWith({ "x-shared-secret": wrong }))).toBe(false);
  });

  it("rejects a wrong secret of different length (length-guard, no throw)", () => {
    // A shorter/longer header must not reach crypto.timingSafeEqual, which throws
    // on unequal-length buffers — it has to be caught by the length guard first.
    expect(verifySharedSecret(reqWith({ "x-shared-secret": "short" }))).toBe(false);
    expect(
      verifySharedSecret(reqWith({ "x-shared-secret": secret() + "extra" })),
    ).toBe(false);
  });

  it("fails closed when PLANTS_SHARED_SECRET is unset", () => {
    const saved = process.env.PLANTS_SHARED_SECRET;
    delete process.env.PLANTS_SHARED_SECRET;
    try {
      expect(verifySharedSecret(reqWith({ "x-shared-secret": "anything" }))).toBe(false);
    } finally {
      process.env.PLANTS_SHARED_SECRET = saved;
    }
  });
});

// isSameOriginRequest permits first-party browser actions (in-app export/import)
// while blocking cross-site/CSRF callers, without the server-to-server secret.
describe("isSameOriginRequest — first-party gate", () => {
  const ORIGIN = "https://garden.example";
  const PREV_ORIGIN = process.env.NEXT_PUBLIC_APP_ORIGIN;
  beforeAll(() => {
    process.env.NEXT_PUBLIC_APP_ORIGIN = ORIGIN;
  });
  afterAll(() => {
    if (PREV_ORIGIN === undefined) delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    else process.env.NEXT_PUBLIC_APP_ORIGIN = PREV_ORIGIN;
  });

  const reqWith = (headers: Record<string, string>) =>
    new Request(`${ORIGIN}/api/export`, { headers });

  it("accepts Sec-Fetch-Site: same-origin", () => {
    expect(isSameOriginRequest(reqWith({ "sec-fetch-site": "same-origin" }))).toBe(true);
  });

  it("accepts Sec-Fetch-Site: none (user-initiated, e.g. address bar)", () => {
    expect(isSameOriginRequest(reqWith({ "sec-fetch-site": "none" }))).toBe(true);
  });

  it("rejects Sec-Fetch-Site: cross-site", () => {
    expect(isSameOriginRequest(reqWith({ "sec-fetch-site": "cross-site" }))).toBe(false);
  });

  it("falls back to Origin match when Sec-Fetch-Site is absent", () => {
    expect(isSameOriginRequest(reqWith({ origin: ORIGIN }))).toBe(true);
    expect(isSameOriginRequest(reqWith({ origin: "https://evil.example" }))).toBe(false);
  });

  it("rejects when neither fetch-metadata nor a matching Origin is present", () => {
    expect(isSameOriginRequest(reqWith({}))).toBe(false);
  });
});
