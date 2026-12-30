import type { Result } from "./result";

// The service worker can be disabled by a browser or fail during installation.
// Bound every readiness wait, including the status check and disable path.
export async function withDeadline<T>(work: Promise<T>, ms = 4000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Device did not respond")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function pushRequest<T>(path: "subscribe" | "unsubscribe" | "test", body: unknown) {
  const response = await fetch("/api/push/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const result: Result<T> = await response.json();
  if (!result.ok || !response.ok) throw new Error("Device operation failed");
  return result.data;
}

export async function removeDevice(sub: PushSubscription, signingOut = false) {
  let server = false;
  try {
    await pushRequest("unsubscribe", { endpoint: sub.endpoint });
    server = true;
  } catch {
    if (!signingOut) return "server";
  }
  try {
    if (!(await withDeadline(sub.unsubscribe()))) return "device";
    return server ? "removed" : "server";
  } catch {
    return "device";
  }
}

export async function clearDeviceOnSignOut() {
  if (!("serviceWorker" in navigator)) return true;
  try {
    const registration = await withDeadline(navigator.serviceWorker.getRegistration("/"));
    if (!registration) return true;
    // Clearing visible notices can fail independently of unsubscribing.
    // Always attempt to remove the device before the session ends.
    let cleared = true;
    if (registration.getNotifications) {
      try {
        const items = await withDeadline(registration.getNotifications());
        for (const item of items) item.close();
      } catch {
        cleared = false;
      }
    }
    if (!registration.pushManager) return cleared;
    const subscription = await withDeadline(registration.pushManager.getSubscription());
    const removed = !subscription || (await removeDevice(subscription, true)) === "removed";
    return cleared && removed;
  } catch {
    return false;
  }
}
