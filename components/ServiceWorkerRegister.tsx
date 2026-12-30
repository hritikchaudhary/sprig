"use client";
import { useEffect } from "react";
import { clearSetup } from "@/lib/setup-session";

export function ServiceWorkerRegister({ account }: { account: string | null }) {
  useEffect(() => {
    // A restored document can otherwise reveal the previous session from
    // the browser's in-memory back/forward cache, bypassing HTTP no-store.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    const leave = () => {
      clearSetup();
      if (location.pathname !== "/sign-in") location.replace("/sign-in");
    };
    const signedOut = (event: StorageEvent) => {
      if (event.key === "sprig-signout") leave();
    };
    // Another tab can switch accounts after expiry, without a sign-out.
    // No account information travels over the channel or into local storage.
    let cancelled = false;
    let checking = false;
    async function checkSession() {
      if (!account || checking || cancelled) return;
      checking = true;
      try {
        const response = await fetch("/api/auth/get-session", { cache: "no-store" });
        if (!response.ok) return;
        const session = await response.json();
        if (cancelled || session?.user?.id === account) return;
        clearSetup();
        location.replace(
          session?.user?.id
            ? "/plants"
            : "/sign-in?redirect=" + encodeURIComponent(location.pathname + location.search),
        );
      } catch {
        /* Keep the current page usable during a network interruption. */
      } finally {
        checking = false;
      }
    }
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel("sprig-auth");
      channel.onmessage = (event) => {
        if (event.data === "signed-out") leave();
        else if (event.data === "check-session") void checkSession();
      };
      if (account) channel.postMessage("check-session");
    } catch {
      /* Storage events also work on browsers without BroadcastChannel. */
    }
    // Some browsers start listening for storage changes only after first use.
    const version = () => {
      try {
        return localStorage.getItem("sprig-signout");
      } catch {
        return null;
      }
    };
    const initial = version();
    const resumed = () => {
      if (document.hidden) return;
      if (initial !== version()) leave();
      else void checkSession();
    };
    document.addEventListener("visibilitychange", resumed);
    window.addEventListener("pageshow", restored);
    window.addEventListener("storage", signedOut);
    return () => {
      cancelled = true;
      channel?.close();
      document.removeEventListener("visibilitychange", resumed);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("storage", signedOut);
    };
  }, [account]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        // Always check for an updated SW on load. The new SW will skipWaiting +
        // claim, so subsequent navigations get fresh content immediately.
        reg.update().catch(() => {});
      })
      .catch(() => {});
  }, []);
  return null;
}
