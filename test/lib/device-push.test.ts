import { afterEach, expect, test, vi } from "vitest";
import { clearDeviceOnSignOut } from "@/lib/device-push";

afterEach(() => vi.unstubAllGlobals());

test("a device notification error still attempts to unsubscribe on sign-out", async () => {
  const unsubscribe = vi.fn(async () => true);
  const post = vi.fn(async () => Response.json({ ok: true, data: null }));
  vi.stubGlobal("fetch", post);
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({
        getNotifications: async () => {
          throw Error("Notifications not available");
        },
        pushManager: {
          getSubscription: async () => ({ endpoint: "https://example.test/synthetic", unsubscribe }),
        },
      }),
    },
  });
  expect(await clearDeviceOnSignOut()).toBe(false);
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledWith("/api/push/unsubscribe", expect.objectContaining({ method: "POST" }));
});
