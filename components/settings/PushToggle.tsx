"use client";
import { useCallback, useEffect, useState } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { pushRequest, removeDevice, withDeadline } from "@/lib/device-push";

/**
 * Per-device Web Push enrollment. Requests notification permission, creates a
 * PushSubscription against the server's VAPID key, and registers it with the
 * backend. Each device (phone, laptop) enrolls separately. Shows a clear state
 * for the cases that actually happen: unsupported, server-not-configured,
 * blocked, available, and enabled.
 *
 * iOS note: Safari only exposes PushManager once the PWA is installed to the
 * Home Screen, so on a normal Safari tab this correctly reports "unsupported"
 * with guidance.
 */

// VAPID public keys are base64url; the Push API wants the raw bytes as an
// ArrayBuffer-backed view (allocate the ArrayBuffer explicitly so the type is
// Uint8Array<ArrayBuffer>, which `applicationServerKey: BufferSource` requires).
function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type State =
  | "loading"
  | "insecure"
  | "unsupported"
  | "unconfigured"
  | "ready"
  | "denied"
  | "enabled"
  | "unsaved"
  | "unavailable";
const help: Record<State, string> = {
  loading: "Checking this device…",
  insecure: "Push needs a secure connection. Use HTTPS or localhost.",
  unsupported: "This browser does not support push here. On iPhone, open Sprig from the Home Screen.",
  unconfigured: "Push is not configured. The operator can set up Web Push keys on the server.",
  ready: "Enable care reminders for this browser. Permission is only requested when you choose Enable push.",
  denied: "Notifications are blocked. Allow them for this site in browser settings, then check again.",
  enabled: "Enabled on this device",
  unsaved: "This browser has a subscription that is not confirmed for this account.",
  unavailable: "Could not reach the service worker or server. Check your connection and try again.",
};

export function PushToggle({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState<"enable" | "test" | "disable">();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, recheck] = useState(0);

  const status = useCallback(async (): Promise<State> => {
    if (!window.isSecureContext) return "insecure";
    if (!vapidPublicKey) return "unconfigured";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
      return "unsupported";
    if (Notification.permission === "denied") return "denied";
    const reg = await withDeadline(navigator.serviceWorker.ready);
    const sub = await withDeadline(reg.pushManager.getSubscription());
    if (!sub) return "ready";
    const result = await pushRequest<{ subscribed: boolean }>("subscribe", {
      ...sub.toJSON(),
      verifyOnly: true,
    });
    return result.subscribed ? "enabled" : "unsaved";
  }, [vapidPublicKey]);

  useEffect(() => {
    let current = true;
    status()
      .then((value) => {
        if (current) setState(value);
      })
      .catch(() => {
        if (current) setState("unavailable");
      });
    return () => {
      current = false;
    };
  }, [attempt, status]);

  async function act(action: "enable" | "test" | "disable") {
    if (!vapidPublicKey || busy) return;
    setBusy(action);
    setError("");
    setMessage("");
    try {
      if (action === "enable") {
        const permission =
          Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
        if (permission === "denied") return setState("denied");
        if (permission !== "granted") {
          setState("ready");
          setMessage("Permission dismissed. Push is still off.");
          return;
        }
      }
      const reg = await withDeadline(navigator.serviceWorker.ready);
      const existing = await withDeadline(reg.pushManager.getSubscription());
      if (action === "enable") {
        const sub =
          existing ??
          (await withDeadline(
            reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
            }),
            15000,
          ));
        setState("unsaved");
        const result = await pushRequest<{ subscribed: boolean }>("subscribe", sub.toJSON());
        if (!result.subscribed) throw new Error("Server did not confirm");
        setState("enabled");
      } else if (!existing) {
        setState("ready");
        setError("The device subscription is missing. Enable push again.");
      } else if (action === "test") {
        const result = await pushRequest<{ delivered: number }>("test", { endpoint: existing.endpoint });
        if (result.delivered !== 1) throw new Error("Not delivered");
        setMessage("Test accepted by the push service for this device.");
      } else {
        const result = await removeDevice(existing);
        if (result === "server")
          return setError("Server removal was not confirmed. Check your connection and retry Disable.");
        if (result === "device") {
          setState("unsaved");
          return setError("Removed on the server. Retry Disable to finish on this device.");
        }
        setState("ready");
        setMessage("Push disabled on this device.");
      }
    } catch {
      if (action === "test") {
        setError("Test delivery failed. Check the subscription and try again.");
        recheck((v) => v + 1);
      } else if (action === "disable") setError("Could not confirm removal. Retry Disable.");
      else setError("Could not enable push. Check your connection and retry.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Web Push</CardTitle>
      </CardHeader>
      <CardBody className="space-y-3">
        <p role="status" className="text-sm text-(--color-ink-muted)">
          {help[state]} {message}
        </p>
        {(state === "denied" || state === "unavailable") && (
          <Button
            variant="secondary"
            onClick={() => {
              setState("loading");
              setError("");
              setMessage("");
              recheck((v) => v + 1);
            }}
          >
            Check again
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          {(state === "ready" || state === "unsaved") && (
            <Button disabled={!!busy} loading={busy === "enable"} onClick={() => act("enable")}>
              Enable push
            </Button>
          )}
          {state === "enabled" && (
            <Button
              variant="secondary"
              disabled={!!busy}
              loading={busy === "test"}
              onClick={() => act("test")}
            >
              Send test
            </Button>
          )}
          {(state === "enabled" || state === "unsaved") && (
            <Button
              variant="secondary"
              disabled={!!busy}
              loading={busy === "disable"}
              onClick={() => act("disable")}
            >
              Disable
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-(--color-warn-600)">
            {error}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
