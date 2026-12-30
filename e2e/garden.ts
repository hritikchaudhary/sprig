import type { Page, Route, TestInfo } from "@playwright/test";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

export async function evidence(page: Page, info: TestInfo, name: string) {
  const root = process.env.SPRIG_EVIDENCE_DIR;
  if (!root) return;
  await page.screenshot({
    path: join(root, `${info.project.name}-${name}.png`),
    animations: "disabled",
    fullPage: false,
  });
}

// Writable fixtures are restricted to a database created by browser-tests.mjs.
export async function browserDatabase() {
  const target = new URL(process.env.DATABASE_URL ?? "http://invalid");
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !["127.0.0.1", "localhost"].includes(target.hostname) ||
    !/^\/sprig_browser_[a-f0-9]{32}$/.test(target.pathname) ||
    target.search
  )
    throw Error("Disposable browser database required");
  const db = new pg.Client(target.href);
  await db.connect();
  return db;
}
export async function fixtureGarden(
  page: Page,
  options: { ai?: boolean; count?: number; name?: string } = {},
) {
  const db = await browserDatabase();
  await page.goto("/plants");
  const {
    rows: [{ id: owner }],
  } = await db.query('SELECT id FROM "user" ORDER BY created_at LIMIT 1');
  await db.query(
    "INSERT INTO settings(id,user_id,onboarded_at,ai_enabled) VALUES($1,$2,NULL,false) ON CONFLICT(user_id) DO NOTHING",
    [randomUUID(), owner],
  );
  const {
    rows: [prefs],
  } = await db.query("SELECT onboarded_at,ai_enabled FROM settings WHERE user_id=$1", [owner]);
  await db.query("UPDATE settings SET onboarded_at=1,ai_enabled=$1 WHERE user_id=$2", [!!options.ai, owner]);
  const ids: string[] = [];
  const provider = randomUUID();
  if (options.ai)
    await db.query(
      "INSERT INTO provider_credentials(id,user_id,provider,label,base_url,default_model) VALUES($1,$2,'ollama-local','Fixture','http://127.0.0.1:11439/api','fixture')",
      [provider, owner],
    );
  for (let index = 0; index < (options.count ?? 1); index++) {
    const id = randomUUID();
    ids.push(id);
    await db.query("INSERT INTO plants(id,nickname,user_id) VALUES($1,$2,$3)", [
      id,
      (options.name ?? "Fern") + " " + (index + 1),
      owner,
    ]);
    await db.query(
      "INSERT INTO schedules(id,user_id,plant_id,task_type,interval_days,next_due_at) VALUES($1,$2,$3,'water',7,$4)",
      [randomUUID(), owner, id, Date.now() - (30 - index) * 86400000],
    );
  }
  return {
    ids,
    db,
    owner,
    async dispose() {
      try {
        // Parent deletion waits for any cutting writer's FOR SHARE lock.
        // A second statement sees its committed child even if the page
        // closed before the test received the new ID.
        await db.query("DELETE FROM plants WHERE user_id=$1 AND id=ANY($2)", [owner, ids]);
        await db.query("DELETE FROM plants WHERE user_id=$1 AND parent_plant_id=ANY($2)", [owner, ids]);
        await db.query("DELETE FROM provider_credentials WHERE id=$1", [provider]);
        await db.query("UPDATE settings SET onboarded_at=$1,ai_enabled=$2 WHERE user_id=$3", [
          prefs.onboarded_at,
          prefs.ai_enabled,
          owner,
        ]);
      } finally {
        await db.end();
      }
    },
  };
}

// A route can also receive a prefetch or an in-flight navigation. Only
// interrupt the intended action, and leave subsequent retries untouched.
export async function interruptAction(page: Page, path: string) {
  const matches = (url: URL) => url.pathname === path;
  let intercepted = false;
  const interrupt = async (route: Route) => {
    const request = route.request();
    if (intercepted || request.method() !== "POST" || !request.headers()["next-action"])
      return route.fallback();
    intercepted = true;
    await page.unroute(matches, interrupt);
    await route.abort();
  };
  await page.route(matches, interrupt);
}

export async function dropSaveResponse(page: Page, path: string) {
  // Let the real browser send its multipart body. Some WebKit versions
  // omit file bytes when Playwright proxies a multipart request via route.fetch.
  await page.evaluate((path) => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      const response = await original(input, init);
      if (init?.method === "POST" && new URL(response.url).pathname === path) {
        window.fetch = original;
        await response.arrayBuffer();
        throw new TypeError("Fixture dropped the completed response");
      }
      return response;
    };
  }, path);
}
