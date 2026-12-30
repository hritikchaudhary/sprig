// Only public install artwork is cached. Every garden request goes to the server.
const VERSION = "sprig-public-v5";
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (/^plants-v[1-4]$/.test(key) || (key.startsWith("sprig-public-v") && key !== VERSION))
          await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || event.request.method !== "GET") return;
  if (["/icon-192.png", "/icon-512.png"].includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        const hit = await cache.match(event.request);
        if (hit) return hit;
        const response = await fetch(event.request);
        if (response.ok) await cache.put(event.request, response.clone());
        return response;
      })(),
    );
  } else if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(
        () =>
          new Response(
            `<!doctype html><html lang="en"><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Offline · Sprig</title>
            <style>
              :root{color-scheme:light dark;font:1rem/1.5 system-ui,sans-serif}
              body{margin:0;display:grid;min-height:100vh;place-items:center;text-align:center;background:light-dark(#fcfcf8,#131c17);color:light-dark(#1d2b22,#f2f4e9)}
              main{padding:24px;max-width:24rem}
              h1{font:normal 2.6rem/1.1 Georgia,serif;letter-spacing:-.04em}
              a{display:inline-block;padding:12px 22px;border-radius:2rem;margin-top:8px;text-decoration:none;font-weight:700;background:light-dark(#20553b,#b5e7a9);color:light-dark(#fcfcf8,#131c17)}
              a:focus-visible{outline-offset:4px}
            </style></head>
            <body><main><h1>You’re offline</h1><p>Reconnect to view or update your garden. Changes are not queued.</p>
            <a href="">Try again</a></main></body></html>`,
            {
              status: 503,
              headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
            },
          ),
      ),
    );
  }
});

/* ---------------------------------------------------------------------------
 * Web Push — care reminders.
 *
 * The server (lib/push.ts) sends an encrypted JSON payload:
 *   { title, body, url?, tag?, actions?: [{ action, title, url, method?, body? }] }
 * We render a notification; action buttons that carry a url fire a background
 * fetch (e.g. POST a signed snooze token to /api/cron/snooze) WITHOUT opening
 * the app, while a plain tap focuses/opens the app at `url`.
 * -------------------------------------------------------------------------*/
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "Sprig", body: event.data.text() };
  }
  const { title = "Sprig", body = "", url, tag, actions } = payload;

  // Split actions into what the Notification API shows (action + title) and a
  // private map the click handler uses to know what to do per action id.
  const shown = [];
  const actionMap = Object.create(null);
  if (Array.isArray(actions)) {
    for (const a of actions) {
      if (!a || !a.action) continue;
      shown.push({ action: a.action, title: a.title || a.action });
      actionMap[a.action] = { url: a.url, method: a.method, body: a.body };
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: url || "/", actionMap },
      actions: shown.slice(0, 2), // most platforms render at most 2 buttons
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const map = data.actionMap || {};

  const action = event.action && Object.hasOwn(map, event.action) ? map[event.action] : null;
  function internal(raw) {
    try {
      const url = new URL(raw || "/", self.location.origin);
      if (url.origin === self.location.origin && !url.username && !url.password) return url;
    } catch {
      /* malformed notification */
    }
    return null;
  }

  const destination = internal(action?.url);
  if (destination?.pathname === "/api/cron/snooze" && action.method === "POST") {
    event.waitUntil(
      (async () => {
        try {
          const response = await fetch(destination.href, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: action.body,
            credentials: "omit",
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok || !(await response.json()).ok) throw Error("Unconfirmed");
        } catch {
          await self.registration.showNotification("Snooze was not confirmed", {
            body: "Open Sprig to check the task and retry.",
            data: { url: "/" },
          });
        }
      })(),
    );
    return;
  }

  const route = (action && !action.method && destination) || internal(data.url);
  const target = route && !route.pathname.startsWith("/api/") ? route.href : self.location.origin + "/";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const match = all.find((client) => client.url === target);
      if (match?.focus) return match.focus();
      for (const client of all) {
        if (!client.navigate || !client.focus || !internal(client.url)) continue;
        try {
          const navigated = await client.navigate(target);
          if (navigated) return navigated.focus();
        } catch {
          /* a closing or busy tab should not swallow the tap */
        }
      }
      return self.clients.openWindow?.(target);
    })(),
  );
});
