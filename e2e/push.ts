import type { Page } from "@playwright/test";

export async function fakePush(
  page: Page,
  mode: "normal" | "insecure" | "unsupported" | "waiting" = "normal",
) {
  await page.addInitScript((mode) => {
    let permission: NotificationPermission = "default";
    let requests = 0;
    let denyRemoval = false;
    const manager = {
      getSubscription: async () => (localStorage.getItem("test-device") ? subscription : null),
      subscribe: async () => {
        localStorage.setItem("test-device", "enabled");
        return subscription;
      },
    };
    const subscription = {
      endpoint: "https://push.example.test/synthetic",
      toJSON() {
        return { endpoint: this.endpoint, keys: { p256dh: "fake-public", auth: "fake-auth" } };
      },
      unsubscribe: async () => {
        if (denyRemoval) return false;
        localStorage.removeItem("test-device");
        return true;
      },
    };
    const registration = { pushManager: manager, update: async () => {}, getNotifications: async () => [] };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        register: async () => registration,
        getRegistration: async () => registration,
        ready: mode === "waiting" ? new Promise(() => {}) : Promise.resolve(registration),
      },
    });
    if (mode === "insecure") Object.defineProperty(window, "isSecureContext", { value: false });
    Object.defineProperty(window, "PushManager", { value: function PushManager() {}, configurable: true });
    if (mode === "unsupported") Reflect.deleteProperty(window, "PushManager");
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: {
        get permission() {
          return permission;
        },
        requestPermission: async () => {
          requests++;
          return permission;
        },
      },
    });
    Object.defineProperty(window, "mockPush", {
      value: {
        permission: (next: NotificationPermission) => (permission = next),
        denyRemoval: (next: boolean) => (denyRemoval = next),
        requests: () => requests,
      },
    });
  }, mode);
}

declare global {
  interface Window {
    mockPush: {
      permission: (v: NotificationPermission) => void;
      denyRemoval: (v: boolean) => void;
      requests: () => number;
    };
  }
}
