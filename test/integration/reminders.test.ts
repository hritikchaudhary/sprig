import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";
import { user } from "@/db/auth-schema";
import { pushSubscriptions } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { notifyUser } from "@/lib/notify";
import { POST as subscribe } from "@/app/api/push/subscribe/route";
import { POST as unsubscribe } from "@/app/api/push/unsubscribe/route";
import { POST as sendTest } from "@/app/api/push/test/route";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification: send } }));
const a = crypto.randomUUID(),
  b = crypto.randomUUID();
let owner = a;
vi.mock("@/lib/tenant", () => ({ requireUserId: async () => owner, getOptionalUserId: async () => owner }));
const first = "https://fcm.googleapis.com/fcm/send/" + crypto.randomUUID();
const second = first + "-two",
  other = first + "-other";
function request(endpoint: string, site = "same-origin", verifyOnly = false) {
  return new Request("http://127.0.0.1/api/push", {
    method: "POST",
    headers: { "sec-fetch-site": site, "content-type": "application/json" },
    body: JSON.stringify({ endpoint, keys: { auth: "example", p256dh: "example" }, verifyOnly }),
  });
}
describe.runIf(process.env.TEST_DATABASE_URL)("device reminders", () => {
  beforeAll(async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "fixture");
    vi.stubEnv("VAPID_PRIVATE_KEY", "fixture");
    vi.stubEnv("NTFY_URL", "http://127.0.0.1:9500");
    vi.stubEnv("NTFY_TOPIC", "fixture");
    vi.stubEnv("PLANTS_MODE", "selfhost");
    vi.stubEnv("AUTH_MODE", "multi");
    await db.insert(user).values([a, b].map((id) => ({ id, email: id + "@example.test", name: "Test" })));
  });
  afterEach(() => {
    owner = a;
    vi.unstubAllGlobals();
    send.mockReset();
  });
  afterAll(async () => {
    await db.delete(user).where(inArray(user.id, [a, b]));
    vi.unstubAllEnvs();
  });
  it("refuses a cross-site subscription, test or removal without a side effect", async () => {
    for (const route of [subscribe, sendTest, unsubscribe]) {
      const response = await route(request(first, "cross-site"));
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ ok: false });
    }
    expect(send).not.toHaveBeenCalled();
    expect(
      await db
        .select()
        .from(pushSubscriptions)
        .where(inArray(pushSubscriptions.userId, [a, b])),
    ).toHaveLength(0);
  });
  it("checks both the owner and current device on a test delivery", async () => {
    owner = b;
    expect((await subscribe(request(other))).status).toBe(200);
    owner = a;
    for (const endpoint of [first, second]) expect((await subscribe(request(endpoint))).status).toBe(200);
    expect(await (await subscribe(request(other, "same-origin", true))).json()).toMatchObject({
      ok: true,
      data: { subscribed: false },
    });
    expect(await (await sendTest(request(other))).json()).toMatchObject({ ok: false });
    expect(send).not.toHaveBeenCalled();
    expect(await (await sendTest(request(first))).json()).toMatchObject({ ok: true, data: { delivered: 1 } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].endpoint).toBe(first);
    send.mockRejectedValueOnce({ statusCode: 410 });
    expect((await sendTest(request(first))).ok).toBe(false);
    expect(await (await subscribe(request(first, "same-origin", true))).json()).toMatchObject({
      ok: true,
      data: { subscribed: false },
    });
    expect((await unsubscribe(request(other))).ok).toBe(true);
    owner = b;
    expect(await (await subscribe(request(other, "same-origin", true))).json()).toMatchObject({
      ok: true,
      data: { subscribed: true },
    });
  });
  it("does not publish multi-user reminders to a shared ntfy topic", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await notifyUser(a, { message: "Fixture" });
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("AUTH_MODE", "single");
    try {
      expect(await notifyUser(a, { message: "Fixture" })).toBe(true);
      expect(fetch).toHaveBeenCalledTimes(1);
      vi.stubEnv("NTFY_TOPIC", "");
      await notifyUser(a, { message: "Fixture" });
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubEnv("AUTH_MODE", "multi");
    }
  });
});
