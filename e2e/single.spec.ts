import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === "http://127.0.0.1:3409" ? route.continue() : route.abort(),
  );
});
import "./finder";
import "./directory";

test("blank auth secret boots and Calendar retains keyboard selection", async ({ page, request }) => {
  expect((await request.get("/api/auth/get-session")).status()).toBe(200);
  let signInChecks = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/auth/get-session") signInChecks++;
  });
  await page.goto("/calendar?m=2024-01&d=2024-01-31");
  const cell = page.getByRole("button", { name: /January 31, 2024/ });
  await cell.focus();
  await cell.press("PageDown");
  await expect(page).toHaveURL(/m=2024-02&d=2024-02-29/);
  const leapDay = page.getByRole("button", { name: /February 29, 2024/ });
  await expect(leapDay).toBeFocused();
  await expect(page).toHaveTitle("Calendar · Sprig");
  expect(signInChecks).toBe(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);

  // Repeat the key as soon as the selection changes, before a delayed
  // focus update for March 1 can consume the request to move to March 2.
  await leapDay.evaluate((day) => {
    const repeat = new MutationObserver(() => {
      repeat.disconnect();
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
    });
    repeat.observe(day, { attributes: true, attributeFilter: ["aria-pressed"] });
  });
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("button", { name: /March 2, 2024/ })).toBeFocused();
});

import sharp from "sharp";
test("rooms, light estimates and plant memberships need an explicit choice", async ({ page }, info) => {
  test.setTimeout(60000);
  const fixture = await fixtureGarden(page, { ai: true });
  const {
    db,
    owner,
    ids: [plant],
  } = fixture;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("/settings/rooms");
    const file = page.getByRole("main").locator('input[aria-label="Room photo"]');
    const camera = page.waitForEvent("filechooser");
    await button("Take a photo").click();
    const first = await camera;
    expect(await first.element().getAttribute("capture")).toBe("environment");
    await first.setFiles({ name: "shade.png", mimeType: "image/png", buffer: Buffer.from("corrupt") });
    await expect(page.getByRole("alert").filter({ hasText: /Choose a readable/ })).toBeVisible();
    const bytes = await sharp({ create: { width: 80, height: 60, channels: 3, background: "#dfeccd" } })
      .png()
      .toBuffer();
    const library = page.waitForEvent("filechooser");
    await button("Pick from library").click();
    const second = await library;
    expect(await second.element().getAttribute("capture")).toBeNull();
    await second.setFiles({ name: "shade.png", mimeType: "image/png", buffer: bytes });
    await expect(page.getByText("Diffuse light", { exact: true })).toBeVisible();
    await expect(page.getByText(/Add a room above/)).toBeVisible();
    await expect(button("Apply")).toHaveCount(0);
    const name = page.getByRole("textbox", { name: "Room name", exact: true });
    await name.fill("   ");
    await name.press("Enter");
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toBeFocused();
    await page.getByRole("textbox", { name: "Room emoji", exact: true }).fill("🌿");
    await name.fill("Patio");
    await name.press("Enter");
    const remove = button("Remove room Patio");
    await expect(remove).toBeVisible();
    await name.fill(" PATIO ");
    await button("Add room").click();
    await expect(page.getByText(/room with that name already exists/)).toBeVisible();
    await expect(name).toHaveValue(" PATIO ");
    await name.fill("");
    await file.setInputFiles({ name: "shade.png", mimeType: "image/png", buffer: bytes });
    const select = page.getByRole("combobox", { name: "Save to room" });
    await expect(select).toBeVisible();
    await expect(button("Apply")).toBeDisabled();
    const read = async () =>
      (await db.query("SELECT id,light_level FROM rooms WHERE user_id=$1 AND name='Patio'", [owner])).rows[0];
    const room = (await read()).id;
    await select.selectOption(room);
    expect((await read()).light_level).toBeNull();
    await button("Apply").click();
    await expect(page.getByText("Bright indirect saved to Patio.", { exact: true })).toBeVisible();
    expect((await read()).light_level).toBe("bright_indirect");
    await db.query("UPDATE plants SET room_id=$1 WHERE id=$2", [room, plant]);
    for (const [kind, item] of [
      ["Tag", "Greens"],
      ["Collection", "Ferns"],
    ]) {
      const field = page.getByRole("textbox", { name: kind + " name", exact: true });
      await field.fill(item);
      await field.press("Enter");
      await expect(button("Remove " + kind.toLowerCase() + " " + item)).toBeVisible();
    }
    await page.goto("/plants/" + plant + "?tab=info");
    const tag = page.getByRole("switch", { name: /tag · Greens/i });
    const collection = page.getByRole("switch", { name: /collection · Ferns/i });
    for (const toggle of [tag, collection]) {
      await toggle.press("Space");
      await expect(toggle).toBeChecked();
    }
    await page.reload();
    await expect(tag).toBeChecked();
    await expect(collection).toBeChecked();
    await tag.tap();
    await expect(tag).not.toBeChecked();
    await page.getByRole("link", { name: "Manage tags and collections" }).click();
    await expect(remove).toBeVisible();
    await expect(page.getByRole("list", { name: "Rooms", exact: true })).toContainText(
      "1 plant · bright indirect",
    );
    await expect(page.getByRole("list", { name: "Collections", exact: true })).toContainText("1 plant");
    await expect(page.getByRole("list", { name: "Tags", exact: true })).toContainText("0 plants");
    await evidence(page, info, "rooms-320");
    await remove.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Unassigned");
    await expect(button("Cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(remove).toBeVisible();
    expect((await read()).id).toBe(room);
    for (const action of [remove, button("Remove tag Greens"), button("Remove collection Ferns")]) {
      await action.click();
      await dialog.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(action).toHaveCount(0);
    }
    expect((await db.query("SELECT room_id FROM plants WHERE id=$1", [plant])).rows[0].room_id).toBeNull();
    await page.goto("/plants/rooms");
    await expect(page.getByText(/Unassigned/).first()).toBeVisible();
  } finally {
    await fixture.dispose();
  }
});

test("manual garden, schedule, one-off, care, Undo and restore", async ({ page }, info) => {
  test.setTimeout(90000);
  const name = "Olive " + info.project.name;
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Welcome/);
  await page.getByRole("combobox", { name: "Home city" }).fill("Fixture");
  await page.getByRole("combobox", { name: "Home city" }).press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "lookup" })).toContainText(/unavailable/);
  await button("Skip location").click();
  await button("Continue").click();
  await button("Continue").click();
  await button("Continue without AI").click();
  await button(/do this later/i).click();
  await page.getByRole("link", { name: "Add your first plant" }).click();
  const add = page.getByRole("dialog", { name: "Add a plant" });
  await expect(add.getByRole("textbox", { name: "Plant name" })).toBeFocused();
  await add.getByRole("textbox", { name: "Plant name" }).fill(name);
  await add.getByRole("checkbox", { name: "Add a watering reminder" }).uncheck();
  await add.getByRole("button", { name: "Add plant", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const detail = page.url();
  await page.getByRole("tab", { name: "Care" }).click();
  await page.getByLabel("Every (days)").fill("");
  await expect(page.getByLabel("Every (days)")).toHaveValue("");
  await page.getByLabel("Every (days)").fill("7");
  await button("Add schedule").click();
  await expect(page.getByLabel("Edit Water schedule", { exact: true })).toBeVisible();
  await page.getByLabel("Edit Water schedule", { exact: true }).press("Enter");
  await expect(page.getByLabel("water interval in days")).toBeVisible();
  await expect(page.getByLabel("water interval in days")).toHaveValue("7");
  await expect(page).toHaveURL(/tab=care/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Care" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("textbox", { name: "Task title" }).fill("Check roots");
  await page.getByRole("textbox", { name: "Task title" }).press("Enter");
  const task = button("Mark Check roots done for " + name);
  await expect(task).toBeVisible();
  await page.goto("/");
  await task.click();
  await expect(task).toHaveCount(0);
  await button("Undo").click();
  await expect(task).toBeVisible();
  await page.goto(detail);
  await button("Mark water done for " + name).click();
  const early = page.getByRole("dialog", { name: "Log this early?" });
  await expect(early).toContainText("count the next interval from that due date");
  await expect(button("Cancel")).toBeFocused();
  await button("Log today").press("Enter");
  await expect(page.getByText("Watered · " + name, { exact: true }).first()).toBeVisible();
  await button("Undo").click();
  await expect(page.getByText("Care restored", { exact: true }).first()).toBeVisible();
  await page.goto("/settings/backup");
  const downloaded = page.waitForEvent("download");
  await button("Export garden ZIP").click();
  const file = await (await downloaded).path();
  const input = page.getByRole("main").locator('input[type="file"]');
  await input.setInputFiles(file);
  await expect(button("Cancel")).toBeFocused();
  await button("Cancel").click();
  await expect(page.getByRole("status").filter({ hasText: "No changes made" })).toBeVisible();
  await input.setInputFiles(file);
  await button("Replace garden").click();
  await expect(page.getByText(/Garden restored/)).toBeVisible();
  await page.goto("/");
  await expect(task).toBeVisible();
});

import { interruptAction, evidence, fixtureGarden } from "./garden";
test("chat keeps drafts, stops, retries and applies only reviewed schedule changes", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const fixture = await fixtureGarden(page, { ai: true });
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const interval = async () =>
    (
      await fixture.db.query("SELECT interval_days FROM schedules WHERE plant_id=$1 ORDER BY task_type", [
        fixture.ids[0],
      ])
    ).rows.map((r) => r.interval_days);
  try {
    await page.goto("/plants/" + fixture.ids[0]);
    const chat = button("Ask Sprig · Chat about Fern 1");
    await chat.click();
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await expect(input).toBeFocused();
    await input.fill("Slow");
    await input.press("Shift+Enter");
    await expect(input).toHaveValue("Slow\n");
    await input.press("Escape");
    await expect(chat).toBeFocused();
    await chat.press("Enter");
    await expect(input).toHaveValue("Slow\n");
    await input.press("Enter");
    await expect(page.getByText("Check the soil.", { exact: true })).toBeVisible();
    await expect(button("Review schedule suggestions")).toHaveCount(0);
    await button("Stop").click();
    await expect(button("Retry reply")).toBeVisible();
    await expect(page.getByText("Incomplete reply")).toBeVisible();
    await button("Retry reply").click();
    await expect(page.getByText("Reply complete.")).toBeVisible({ timeout: 10000 });
    await button("Review schedule suggestions").click();
    await expect(page.getByText("Soil still damp")).toBeVisible();
    expect(await interval()).toEqual([7]);
    await page.getByRole("checkbox", { name: /mist/i }).uncheck();
    await evidence(page, info, "chat");
    await button("Apply selected").click();
    await expect(button("Undo schedule changes")).toBeVisible();
    expect(await interval()).toEqual([9]);
    await button("Undo schedule changes").click();
    await expect(page.getByText("Original schedules restored.")).toBeVisible();
    expect(await interval()).toEqual([7]);
    await button("Close chat").click();
    await expect(chat).toBeFocused();
    await page.getByRole("tab", { name: "Care" }).click();
    await button("Optimize").click();
    await expect(page.getByText("Dry air")).toBeVisible();
    await button("Cancel").click();
    expect(await interval()).toEqual([7]);
  } finally {
    await fixture.dispose();
  }
});

import { observeCare } from "./metrics";
test("ten due plants keep the next keyboard target and exactly one completion per tap", async ({
  page,
}, info) => {
  test.setTimeout(75000);
  const fixture = await fixtureGarden(page, { name: "Olive", count: 10 });
  const finishMetrics = await observeCare(page, info);
  const action = (i: number) =>
    page.getByRole("button", { name: "Mark water done for Olive " + i, exact: true });
  const logs = async () =>
    Number(
      (await fixture.db.query("SELECT count(*) FROM care_log WHERE plant_id=ANY($1)", [fixture.ids])).rows[0]
        .count,
    );
  try {
    await page.goto("/");
    await expect(action(1)).toBeVisible();
    await evidence(page, info, "today-ten");
    await action(1).focus();
    for (let i = 1; i <= 10; i++) {
      const current = action(i);
      await expect(current).toBeFocused();
      if (i === 1) {
        await current.evaluate((button) => {
          if (!(button instanceof HTMLButtonElement)) throw Error("Missing action");
          button.click();
          button.click();
        });
      } else {
        await current.press("Enter");
      }
      await expect(current).toHaveCount(0);
      expect(await logs()).toBe(i);
    }
    await finishMetrics();
    await expect(page.getByText("Watered · Olive 10", { exact: true }).first()).toBeVisible();
    const last = page.getByRole("listitem").filter({ hasText: "Watered · Olive 10" });
    const undo = last.getByRole("button", { name: "Undo" });
    await evidence(page, info, "today-ten-complete");
    await expect(undo).toBeInViewport({ ratio: 0.95 });
    expect(
      await undo.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }),
    ).toBe(true);
    await page.keyboard.press("F8");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(undo).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(action(10)).toBeVisible();
    expect(await logs()).toBe(9);
  } finally {
    await fixture.dispose();
  }
});

test("profile keeps an unsaved city for retry and protects newer typing during a save", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  const { db, owner } = fixture;
  const read = async () =>
    (await db.query("SELECT home_city,home_lat,home_lon FROM settings WHERE user_id=$1", [owner])).rows[0];
  const initial = await read();
  const hold = Promise.withResolvers<void>();
  try {
    await page.setViewportSize({ width: 320, height: 690 });
    await page.goto("/settings/profile");
    const city = page.getByRole("combobox", { name: "Change city" });
    const use = page.getByRole("button", { name: "Use this location" });
    const retry = page.getByRole("button", { name: "Retry save" });
    const saved = page.getByText("Settings saved", { exact: true });
    await city.fill("My rooftop");
    await page.getByRole("button", { name: /Keep .*My rooftop.* without weather/ }).tap();
    await interruptAction(page, "/settings/profile");
    await use.press("Enter");
    await expect(retry).toBeVisible();
    expect(await read()).toEqual(initial);
    await expect(city).toHaveValue("My rooftop");
    await expect(use).toBeEnabled();
    await evidence(page, info, "city-save-recovery");
    await retry.tap();
    await expect(saved).toBeVisible();
    await expect(city).toHaveValue("");
    await expect(use).toHaveCount(0);
    expect(await read()).toEqual({ home_city: "My rooftop", home_lat: null, home_lon: null });

    await city.fill("Greenhouse");
    await page.getByRole("option", { name: /Greenhouse, Test/ }).tap();
    await page.route(
      "**/settings/profile",
      async (route) => {
        await hold.promise;
        await route.fallback();
      },
      { times: 1 },
    );
    await use.tap();
    await expect(page.getByText("Saving…", { exact: true })).toBeVisible();
    await city.fill("Newer place");
    await city.press("Escape");
    hold.resolve();
    await expect(saved).toBeVisible();
    await expect(city).toHaveValue("Newer place");
    await expect(use).toHaveCount(0);
    expect(await read()).toEqual({ home_city: "Greenhouse, Test", home_lat: 1, home_lon: 2 });
  } finally {
    hold.resolve();
    await db.query("UPDATE settings SET home_city=$1,home_lat=$2,home_lon=$3 WHERE user_id=$4", [
      initial.home_city,
      initial.home_lat,
      initial.home_lon,
      owner,
    ]);
    await fixture.dispose();
  }
});

test("profile saves the last edit, rejects stale locations and rolls back a failed theme", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  const { db, owner } = fixture;
  try {
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.setViewportSize({ width: 320, height: 690 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto("/settings/profile");
    const city = page.getByRole("combobox", { name: "Change city" });
    await city.fill("Slow");
    await city.press("Enter");
    await expect(button("Find city")).toBeDisabled();
    await city.fill("Nowhere");
    await city.press("Enter");
    await expect(page.getByText(/No city found/)).toBeVisible();
    await expect(button("Use this location")).toHaveCount(0);
    await city.fill("Greenhouse");
    await button("Find city").click();
    await page.getByRole("option", { name: /Greenhouse, Test/ }).tap();
    await button("Use this location").click();
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    await expect(page.getByText("Greenhouse, Test", { exact: true })).toBeVisible();
    const readCity = async () =>
      (await db.query("SELECT home_city,home_lat,home_lon FROM settings WHERE user_id=$1", [owner])).rows[0];
    expect(await readCity()).toEqual({ home_city: "Greenhouse, Test", home_lat: 1, home_lon: 2 });
    await city.fill("  My balcony  ");
    await page.getByRole("button", { name: /Keep .*My balcony.* without weather/ }).tap();
    expect(await readCity()).toEqual({ home_city: "Greenhouse, Test", home_lat: 1, home_lon: 2 });
    await button("Use this location").press("Enter");
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    expect(await readCity()).toEqual({ home_city: "My balcony", home_lat: null, home_lon: null });
    await page.reload();
    await expect(page.getByText("My balcony", { exact: true })).toHaveCount(1);
    await expect(page.getByText("My balcony", { exact: true })).toBeVisible();
    await expect(page.getByText("Weather off", { exact: true })).toBeVisible();
    await button("Clear location").click();
    await button("Advanced").click();
    await button("US fl oz").click();
    await button("Sunday").click();
    await button("Dark").click();
    await button("Light").click();
    await button("Dark").click();
    await page.getByRole("switch", { name: "Pet safety" }).click();
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    const read = async () => (await db.query("SELECT * FROM settings WHERE user_id=$1", [owner])).rows[0];
    expect(await read()).toMatchObject({
      home_city: null,
      home_lat: null,
      home_lon: null,
      units: "oz",
      experience_level: "advanced",
      week_start: 0,
      theme_mode: "dark",
      pet_safety: false,
    });
    await page.reload();
    await expect(button("Dark")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await evidence(page, info, "profile-dark-320");
    await page.route(
      "**/settings/profile",
      (r) => (r.request().method() === "POST" ? r.abort() : r.fallback()),
      { times: 1 },
    );
    await button("Light").click();
    await expect(button("Retry save")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect((await read()).theme_mode).toBe("dark");
    await button("Retry save").click();
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await button("System").click();
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
    await page.goto("/settings");
    await expect(page.getByRole("link", { name: /advanced · US fl oz · system/ })).toBeVisible();
    await evidence(page, info, "settings-320");
    await page.goto("/calendar");
    await expect(page.getByText(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/).first()).toHaveText("Sun");
    await page.goto("/settings/notifications");
    for (const [name, value] of [
      ["From", "23:15"],
      ["Until", "07:45"],
      ["Send at", "08:07"],
    ]) {
      await page.getByLabel(name, { exact: true }).fill(value);
    }
    for (const name of [
      "Daily morning digest",
      "Weekly summary",
      "Water",
      "Fertilize",
      "Repot",
      "Prune",
      "Mist",
      "Rotate",
      "Dust",
      "Photo",
      "Custom tasks",
    ]) {
      const toggle = page.getByRole("switch", { name, exact: true });
      const state = await toggle.getAttribute("aria-checked");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", state === "true" ? "false" : "true");
    }
    await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
    expect(await read()).toMatchObject({
      quiet_hours_start: "23:15",
      quiet_hours_end: "07:45",
      digest_at: "08:07",
      digest_enabled: false,
      weekly_digest_enabled: false,
      notify_water: false,
      notify_dust: false,
    });
    await evidence(page, info, "notifications-320");
  } finally {
    await db.query(
      "UPDATE settings SET units=DEFAULT,experience_level=DEFAULT,week_start=DEFAULT,theme_mode=DEFAULT,pet_safety=DEFAULT,home_city=NULL,home_lat=NULL,home_lon=NULL,quiet_hours_start=DEFAULT,quiet_hours_end=DEFAULT,digest_at=DEFAULT,digest_enabled=DEFAULT,weekly_digest_enabled=DEFAULT,notify_water=DEFAULT,notify_fertilize=DEFAULT,notify_repot=DEFAULT,notify_prune=DEFAULT,notify_rotate=DEFAULT,notify_mist=DEFAULT,notify_dust=DEFAULT,notify_photo=DEFAULT,notify_custom=DEFAULT WHERE user_id=$1",
      [owner],
    );
    await fixture.dispose();
  }
});

import { fakePush } from "./push";
test("enrolls Web Push only on request and recovers from partial server and device failure", async ({
  page,
}) => {
  await fakePush(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const status = (text: RegExp) => page.getByRole("status").filter({ hasText: text });
  await page.goto("/settings/notifications");
  await expect(button("Enable push")).toBeVisible();
  expect(await page.evaluate(() => window.mockPush.requests())).toBe(0);
  await button("Enable push").click();
  await expect(status(/Permission dismissed/)).toBeVisible();
  expect(await page.evaluate(() => window.mockPush.requests())).toBe(1);
  await page.evaluate(() => window.mockPush.permission("denied"));
  await button("Enable push").click();
  await expect(status(/Notifications are blocked/)).toBeVisible();
  await page.evaluate(() => window.mockPush.permission("granted"));
  await button("Check again").click();
  await page.route("**/api/push/subscribe", (route) => route.fulfill({ status: 503, json: { ok: false } }), {
    times: 1,
  });
  await button("Enable push").click();
  await expect(page.getByText(/Could not enable push/)).toBeVisible();
  await expect(button("Send test")).toHaveCount(0);
  await button("Enable push").click();
  await expect(status(/Enabled on this device/)).toBeVisible();
  await page.reload();
  await expect(status(/Enabled on this device/)).toBeVisible();
  await page.route("**/api/push/test", (r) => r.fulfill({ status: 200, json: { ok: false } }), { times: 1 });
  await button("Send test").click();
  await expect(page.getByText(/Test delivery failed/)).toBeVisible();
  await button("Send test").click();
  await expect(status(/Test accepted/)).toBeVisible();
  await page.route("**/api/push/unsubscribe", (r) => r.abort(), { times: 1 });
  await button("Disable").click();
  await expect(page.getByText(/Server removal was not confirmed/)).toBeVisible();
  await page.evaluate(() => window.mockPush.denyRemoval(true));
  await button("Disable").click();
  await expect(page.getByText(/Removed on the server/)).toBeVisible();
  await page.evaluate(() => window.mockPush.denyRemoval(false));
  await button("Disable").click();
  await expect(status(/Push disabled/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("test-device"))).toBeNull();
});

for (const [mode, message] of [
  ["insecure", "secure connection"],
  ["unsupported", "does not support push"],
  ["waiting", "Could not reach the service worker"],
] as const) {
  test("push handles " + mode, async ({ page }) => {
    await fakePush(page, mode);
    await page.goto("/settings/notifications");
    await expect(page.getByRole("status").filter({ hasText: message })).toBeVisible({ timeout: 7500 });
    expect(await page.evaluate(() => window.mockPush.requests())).toBe(0);
  });
}

test.describe("production web app", () => {
  test.use({ serviceWorkers: "allow" });
  test("registers a worker, caches only public icons and recovers after offline navigation", async ({
    page,
    context,
    request,
  }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest).toMatchObject({
      name: "Sprig",
      display: "standalone",
      start_url: "/",
      scope: "/",
      background_color: "#fcfcf8",
      theme_color: "#20553b",
    });
    for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
    await page.goto("/settings");
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker?.controller?.scriptURL), { timeout: 10000 })
      .toContain("/sw.js");
    const result = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
      await fetch("/icon-192.png");
      await fetch("/plants");
      await fetch("/api/images/no-photo");
      const keys = await caches.keys();
      return (
        await Promise.all(
          keys.map(async (key) =>
            (await (await caches.open(key)).keys()).map((item) => new URL(item.url).pathname),
          ),
        )
      ).flat();
    });
    expect(result).toEqual(["/icon-192.png"]);
    await context.setOffline(true);
    try {
      await page.goto("/plants");
      await expect(page.getByRole("heading", { name: /offline/ })).toBeVisible();
      await expect(page.getByText(/Changes are not queued/)).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
    await page.getByRole("link", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "My garden", exact: true })).toBeVisible();
  });
});

import "./recovery";
import "./care";
import "./plants";
import "./restore";
import "./providers";

import "./browse";
import "./onboarding";
import "./calendar";
import "./chat";
import "./matrix";
