import { test, expect } from "@playwright/test";
import { browserDatabase, fixtureGarden, evidence } from "./garden";

// Only an isolated server, before its first page resolves the implicit owner.
// A missing relation simulates an interrupted storage dependency without
// adding a fault switch or a public debugging endpoint to the product.
test("root recovery shows a safe error and retries the original page", async ({ page }, info) => {
  const db = await browserDatabase();
  try {
    await db.query('ALTER TABLE "user" RENAME TO unavailable_owner_fixture');
    try {
      await page.goto("/plants");
      await expect(page.getByRole("heading", { name: "Sprig couldn’t load" })).toBeFocused();
      await expect(page.locator("body")).not.toContainText("unavailable_owner_fixture");
      await evidence(page, info, "recovery-root");
    } finally {
      await db.query('ALTER TABLE unavailable_owner_fixture RENAME TO "user"');
    }
    await page.getByRole("button", { name: "Try again" }).press("Enter");
    await expect(page.getByRole("heading", { name: "My garden", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add plant", exact: true })).toBeVisible();
  } finally {
    await db.end();
  }
});

test("route recovery refetches after repair and Home exits the 404", async ({ page }, info) => {
  const { db, ids, dispose } = await fixtureGarden(page, { name: "Rowan" });
  try {
    await db.query("ALTER TABLE notes RENAME TO unavailable_notes_fixture");
    try {
      await page.goto("/plants/" + ids[0] + "?tab=timeline");
      await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeFocused();
      await expect(page.locator("body")).not.toContainText("unavailable_notes_fixture");
      await evidence(page, info, "recovery-route");
    } finally {
      await db.query("ALTER TABLE unavailable_notes_fixture RENAME TO notes");
    }
    await page.getByRole("button", { name: "Try again" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Rowan 1", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Timeline" })).toHaveAttribute("aria-selected", "true");
    await page.goto("/plants/absent");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeFocused();
    await expect(page).toHaveTitle("Page not found · Sprig");
    await evidence(page, info, "recovery-404");
    await page.getByRole("link", { name: "Back home" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await expect(page).toHaveTitle("Today · Sprig");
    for (const route of ["/plants/absent/edit", "/absent"]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeFocused();
      await expect(page).toHaveTitle("Page not found · Sprig");
    }
  } finally {
    await dispose();
  }
});

test("single mode refuses ambiguous owners before opening a garden or running a tick", async ({
  page,
  request,
}) => {
  const { db, dispose } = await fixtureGarden(page, { name: "Rowan" });
  const id = crypto.randomUUID();
  try {
    await db.query('INSERT INTO "user" (id,name,email) VALUES ($1,$2,$3)', [
      id,
      "Another",
      id + "@example.test",
    ]);
    await page.goto("/plants");
    await expect(page.getByRole("heading", { name: "Sprig couldn’t load" })).toBeVisible();
    await expect(page.getByText("Rowan 1")).toHaveCount(0);
    const secret = process.env.PLANTS_SHARED_SECRET;
    if (!secret) throw Error("The browser server requires disposable cron configuration");
    const failed = await request.post("/api/cron/tick", { headers: { "x-shared-secret": secret } });
    expect(failed.status()).toBe(500);
    expect(await failed.json()).toMatchObject({ ok: false });
  } finally {
    await db.query('DELETE FROM "user" WHERE id=$1', [id]);
    await dispose();
  }
  await page.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(page.getByRole("heading", { name: "My garden", level: 1 })).toBeVisible();
});
