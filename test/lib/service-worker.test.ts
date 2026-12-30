import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync("public/sw.js", "utf8");
const origin = "https://sprig.test";
function worker() {
  const handlers = new Map<string, (event: unknown) => void>();
  const clients = { matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn(), claim: vi.fn() };
  const caches = {
    keys: async () => ["another-app", "plants-v4", "sprig-public-v3"],
    delete: vi.fn(),
    open: vi.fn(),
  };
  const fetch = vi.fn();
  const location = { origin };
  const showNotification = vi.fn();
  const self = {
    addEventListener: (key: string, handler: (event: unknown) => void) => handlers.set(key, handler),
    clients,
    location,
    registration: { showNotification },
  };
  runInNewContext(script, { self, caches, location, fetch, URL, Response, AbortSignal });
  async function dispatch(name: string, props: Record<string, unknown> = {}) {
    const work: Promise<unknown>[] = [];
    const waitUntil = (promise: Promise<unknown>) => work.push(promise);
    handlers.get(name)!({ ...props, waitUntil, respondWith: waitUntil });
    return Promise.all(work);
  }
  function click(url: string, actionMap: Record<string, unknown> = {}) {
    return dispatch("notificationclick", {
      notification: { data: { url, actionMap }, close: vi.fn() },
      action: Object.keys(actionMap)[0],
    });
  }
  return { dispatch, click, caches, fetch, clients, showNotification };
}
describe("service worker", () => {
  it("expires its own caches and leaves private requests to the network", async () => {
    const { dispatch, caches, fetch } = worker();
    await dispatch("activate");
    expect(caches.delete.mock.calls.flat()).toEqual(["plants-v4", "sprig-public-v3"]);
    for (const path of ["/api/images/fixture.webp", "/api/auth/get-session", "/plants?_rsc=x"]) {
      await dispatch("fetch", { request: new Request(origin + path) });
    }
    expect(caches.open).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("focuses the right tab, navigates an existing one, then falls back to a safe new window", async () => {
    const { clients, click } = worker();
    const focus = vi.fn(),
      navigate = vi.fn().mockResolvedValue({ focus });
    const target = origin + "/calendar";
    clients.matchAll.mockResolvedValueOnce([
      { url: origin, focus, navigate },
      { url: target, focus },
    ]);
    await click("/calendar");
    expect(navigate).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledOnce();
    clients.matchAll.mockResolvedValueOnce([{ url: origin, focus, navigate }]);
    await click("/calendar");
    expect(navigate).toHaveBeenCalledWith(target);
    expect(focus).toHaveBeenCalledTimes(2);
    await click("/calendar");
    expect(clients.openWindow).toHaveBeenCalledWith(target);
    await click("https://outside.test");
    expect(clients.openWindow).toHaveBeenLastCalledWith(origin + "/");
    await click("https:////[");
    expect(clients.openWindow).toHaveBeenLastCalledWith(origin + "/");
  });
  it("does not POST arbitrary URLs and reports network or application-level snooze failure", async () => {
    const { click, fetch, showNotification } = worker();
    const snooze = { url: "/api/cron/snooze", method: "POST", body: "{}" };
    for (const url of ["https://outside.test", "/api/import"]) {
      await click("/", { snooze: { ...snooze, url } });
    }
    expect(fetch).not.toHaveBeenCalled();
    fetch
      .mockResolvedValueOnce(Response.json({ ok: false }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    for (let i = 0; i < 3; i++) await click("/", { snooze });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(showNotification).toHaveBeenCalledTimes(2);
    expect(showNotification.mock.calls[0][0]).toMatch(/not confirmed/);
  });
});
