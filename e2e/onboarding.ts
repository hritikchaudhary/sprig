import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { fixtureGarden, evidence, interruptAction } from "./garden";

test("setup ignores late lookups, edits rooms, resumes without credentials and survives an interrupted finish", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const fixture = await fixtureGarden(page, { count: 0 });
  const { db, owner } = fixture;
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const step = (n: number) => page.getByRole("status").filter({ hasText: "Step " + n + " of 5" });
  const heading = page.getByRole("heading", { level: 1 });
  const input = page.getByRole("combobox", { name: "Home city" });
  const queryPrefs = async () =>
    (
      await db.query(
        "SELECT experience_level,home_city,home_lat,home_lon,onboarded_at,ai_enabled FROM settings WHERE user_id=$1",
        [owner],
      )
    ).rows[0];
  const original = await queryPrefs();
  const rooms = async () =>
    (await db.query("SELECT name FROM rooms WHERE user_id=$1 ORDER BY position", [owner])).rows.map(
      (r) => r.name,
    );
  const oldRooms = (await db.query("SELECT id FROM rooms WHERE user_id=$1", [owner])).rows.map((r) => r.id);
  try {
    await db.query("UPDATE settings SET onboarded_at=NULL,ai_enabled=true WHERE user_id=$1", [owner]);
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto("/onboarding");
    await expect(step(1)).toBeVisible();
    await input.fill("Nowhere");
    await input.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("No city found");
    await input.fill("Slow");
    await button("Find city").click();
    await input.fill("Greenhouse");
    await expect(button("Continue")).toBeDisabled();
    await page.waitForTimeout(750);
    await expect(button("Continue")).toBeDisabled();
    await input.press("Enter");
    await expect(page.getByText("Greenhouse, Test")).toBeVisible();
    await input.fill("New city");
    await expect(button("Continue")).toBeDisabled();
    await expect(page.getByText("Greenhouse, Test")).toHaveCount(0);
    await evidence(page, info, "onboarding-city");
    await button("Skip location").click();
    await expect(step(2)).toBeVisible();
    const room = page.getByLabel("Add a room", { exact: true });
    await room.fill("  ");
    await room.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Enter a room name");
    await room.fill("bedroom");
    await room.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("already");
    await button("Edit Living room").click();
    const rename = page.getByRole("textbox", { name: "Room name", exact: true });
    await expect(rename).toBeFocused();
    await rename.fill("Sun room");
    await rename.press("Enter");
    await expect(button("Remove Living room")).toHaveCount(0);
    await button("Remove Bedroom").click();
    await room.fill("Cuttings");
    await button("Add room").press("Enter");
    await expect(button("Remove Cuttings")).toBeVisible();
    await evidence(page, info, "onboarding-rooms");
    await button("Continue").click();
    await expect(step(3)).toBeVisible();
    await expect(heading).toBeFocused();
    await page.getByRole("radio", { name: "Intermediate" }).press("Space");
    await expect(page.getByRole("radio", { name: "Intermediate" })).toBeChecked();
    await evidence(page, info, "onboarding-experience");
    await button("Continue").click();
    await expect(step(4)).toBeVisible();
    await expect(page.getByText(/No provider is configured/)).toBeVisible();
    await button("Use my own AI provider").click();
    await button("Type manually").click();
    await page.getByLabel("Default model").fill("obsolete");
    const key = page.getByLabel("API key", { exact: true });
    const secret = randomUUID();
    await key.fill(secret);
    await page.getByRole("combobox", { name: "Provider" }).click();
    await page.getByRole("option", { name: /Local Ollama/ }).click();
    await expect(key).toHaveCount(0);
    await expect(page.getByLabel("Default model")).toHaveValue("");
    await page.getByRole("combobox", { name: "Provider" }).click();
    await page.getByRole("option", { name: /OpenAI$/ }).click();
    expect((await key.inputValue()).length).toBe(0);
    await key.fill(secret);
    expect(
      await page.evaluate((value) => JSON.stringify([sessionStorage, localStorage]).includes(value), secret),
    ).toBe(false);
    await page.reload();
    await expect(step(4)).toBeVisible();
    await button("Use my own AI provider").click();
    expect((await key.inputValue()).length).toBe(0);
    await button("Back").click();
    await expect(page.getByRole("radio", { name: "Intermediate" })).toBeChecked();
    await button("Back").click();
    await expect(button("Edit Sun room")).toBeVisible();
    await expect(button("Remove Cuttings")).toBeVisible();
    await button("Continue").click();
    await button("Continue").click();
    await evidence(page, info, "onboarding-ai");
    await button("Continue without AI").click();
    await expect(step(5)).toBeVisible();
    await evidence(page, info, "onboarding-finish");
    await button("Back").click();
    await expect(step(4)).toBeVisible();
    await button("Continue without AI").click();
    await page.evaluate(() => {
      const fetch = window.fetch;
      window.fetch = async (input, init) => {
        const result = await fetch(input, init);
        if (init?.method === "POST" && new URL(result.url).pathname === "/onboarding") {
          window.fetch = fetch;
          await result.arrayBuffer();
          throw new TypeError("Fixture lost completion");
        }
        return result;
      };
    });
    const finish = button("Add my first plant");
    await finish.click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("retry");
    const saved = await queryPrefs();
    expect(saved).toMatchObject({
      experience_level: "intermediate",
      home_city: null,
      home_lat: null,
      home_lon: null,
      ai_enabled: false,
    });
    expect(saved.onboarded_at).toBeTruthy();
    expect(await rooms()).toEqual(["Sun room", "Balcony", "Cuttings"]);
    await finish.press("Enter");
    await expect(page).toHaveURL("/plants/new");
    await expect(page.getByRole("textbox", { name: "Nickname", exact: true })).toBeEnabled();
    expect(await queryPrefs()).toEqual(saved);
    expect(await rooms()).toEqual(["Sun room", "Balcony", "Cuttings"]);
    expect((await db.query("SELECT id FROM provider_credentials WHERE user_id=$1", [owner])).rowCount).toBe(
      0,
    );
    expect(await page.evaluate(() => sessionStorage.getItem("sprig-setup"))).toBeNull();
  } finally {
    await db.query("DELETE FROM rooms WHERE user_id=$1 AND NOT (id=ANY($2::text[]))", [owner, oldRooms]);
    await db.query(
      "UPDATE settings SET experience_level=$1,home_city=$2,home_lat=$3,home_lon=$4 WHERE user_id=$5",
      [original.experience_level, original.home_city, original.home_lat, original.home_lon, owner],
    );
    await fixture.dispose();
  }
});

test("city suggestions preserve typing and distinguish places by keyboard and touch", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  const { db, owner } = fixture;
  try {
    await db.query("UPDATE settings SET onboarded_at=NULL WHERE user_id=$1", [owner]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/onboarding");
    const input = page.getByLabel("Home city", { exact: true });
    const options = page.getByRole("option");
    const next = page.getByRole("button", { name: "Continue", exact: true });
    await input.fill("Spr");
    await expect(options).toHaveCount(2);
    await expect(input).toHaveValue("Spr");
    await expect(next).toBeDisabled();
    await evidence(page, info, "city-suggestions");
    await input.press("ArrowDown");
    await input.press("ArrowDown");
    await expect(options.last()).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    await expect(options).toHaveCount(0);
    await expect(input).toHaveValue("Spr");
    await expect(page.getByText("Springfield, South, Test", { exact: true })).toBeVisible();
    await expect(next).toBeEnabled();
    await next.press("Enter");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(input).toHaveValue("Spr");
    await expect(next).toBeEnabled();
    await input.fill("Spring");
    await expect(next).toBeDisabled();
    await expect(options).toHaveCount(2);
    await input.press("Escape");
    await expect(options).toHaveCount(0);
    await expect(input).toHaveValue("Spring");
    await input.press("Enter");
    await page.getByRole("option", { name: /Springfield, North/ }).tap();
    await expect(next).toBeEnabled();
    await expect(page.getByText("Springfield, North, Test", { exact: true })).toBeVisible();
    await page.reload();
    await expect(next).toBeEnabled();
    await expect(input).toHaveValue("Spring");
    await evidence(page, info, "city-confirmed");
    await input.fill("Nowhere");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("No city found");
    await page.getByRole("button", { name: /Keep .*Nowhere.* without weather/ }).tap();
    await expect(next).toBeEnabled();
    await expect(input).toHaveValue("Nowhere");
    await page.reload();
    await expect(next).toBeEnabled();
    await expect(page.getByText("Weather off", { exact: true })).toBeVisible();
    expect(
      (await db.query("SELECT onboarded_at FROM settings WHERE user_id=$1", [owner])).rows[0].onboarded_at,
    ).toBeNull();
  } finally {
    await fixture.dispose();
  }
});

test("setup commits a typed city and a discovered model once after lookup recovery", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const f = await fixtureGarden(page, { count: 0 });
  const { db, owner } = f;
  const b = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
  const prefs = async () =>
    (
      await db.query(
        "SELECT home_city,home_lat,home_lon,onboarded_at,ai_enabled FROM settings WHERE user_id=$1",
        [owner],
      )
    ).rows[0];
  const initial = await prefs();
  const originalRooms = (await db.query("SELECT id FROM rooms WHERE user_id=$1", [owner])).rows.map(
    (row) => row.id,
  );
  const ids = (await db.query("SELECT id FROM provider_credentials WHERE user_id=$1", [owner])).rows.map(
    (row) => row.id,
  );
  try {
    await db.query("UPDATE settings SET onboarded_at=NULL,ai_enabled=true WHERE user_id=$1", [owner]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/onboarding");
    await page.getByRole("combobox", { name: "Home city" }).fill("My courtyard");
    await b(/Keep .*My courtyard.* without weather/).tap();
    for (let i = 0; i < 3; i++) await b("Continue").click();
    await b("Use my own AI provider").click();
    await page.getByRole("combobox", { name: "Provider" }).click();
    await page.getByRole("option", { name: "Local Ollama", exact: true }).click();
    const endpoint = page.getByLabel("Base URL", { exact: true });
    await endpoint.fill("http://127.0.0.1:11439/unavailable");
    await b("Load models").click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Could not list");
    // Move on to the URL as soon as the manual field appears. A deferred
    // focus callback must not redirect the next keystroke to the model.
    const model = page.getByRole("combobox", { name: "Default model" });
    await model.evaluate(
      (select, url) => {
        const observer = new MutationObserver(() => {
          const input = document.getElementById(select.id);
          if (!(input instanceof HTMLInputElement)) return;
          observer.disconnect();
          const receivedFocus = document.activeElement === input;
          url.focus();
          requestAnimationFrame(() => {
            url.dataset.modelFocus = receivedFocus && document.activeElement === url ? "stable" : "lost";
          });
        });
        observer.observe(select.parentElement!, { childList: true });
      },
      await endpoint.elementHandle(),
    );
    await b("Type manually").click();
    await expect(endpoint).toHaveAttribute("data-model-focus", "stable");
    await page.getByRole("textbox", { name: "Default model" }).fill("manual-choice");
    await endpoint.fill("http://127.0.0.1:11439/api");
    await expect(endpoint).toHaveValue("http://127.0.0.1:11439/api");
    await b("Load models").click();
    await expect(model).toHaveValue("manual-choice");
    await model.selectOption("fixture");
    const vision = page.getByRole("combobox", { name: "Vision model" });
    await vision.selectOption("fixture-vision");
    await b("Enable AI").press("Enter");
    await b("Back").click();
    await expect(model).toHaveValue("fixture");
    await expect(vision).toHaveValue("fixture-vision");
    await evidence(page, info, "onboarding-model-confirm");
    expect((await prefs()).onboarded_at).toBeNull();
    await b("Enable AI").click();
    await b(/do this later/i).click();
    await expect(page).toHaveURL("/");
    expect(await prefs()).toMatchObject({
      home_city: "My courtyard",
      home_lat: null,
      home_lon: null,
      ai_enabled: true,
    });
    const saved = await db.query(
      "SELECT provider,default_model,vision_model,api_key_ciphertext IS NULL AS keyless FROM provider_credentials WHERE user_id=$1 AND NOT (id=ANY($2::text[]))",
      [owner, ids],
    );
    expect(saved.rows).toEqual([
      { provider: "ollama-local", default_model: "fixture", vision_model: "fixture-vision", keyless: true },
    ]);
  } finally {
    await db.query("DELETE FROM rooms WHERE user_id=$1 AND NOT (id=ANY($2::text[]))", [owner, originalRooms]);
    await db.query("DELETE FROM provider_credentials WHERE user_id=$1 AND NOT (id=ANY($2::text[]))", [
      owner,
      ids,
    ]);
    await db.query("UPDATE settings SET home_city=$1,home_lat=$2,home_lon=$3 WHERE user_id=$4", [
      initial.home_city,
      initial.home_lat,
      initial.home_lon,
      owner,
    ]);
    await f.dispose();
  }
});

test("Welcome can skip optional setup and save a named plant without AI, location or a photo", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  const { db, owner } = fixture;
  const prefs = async () =>
    (
      await db.query(
        "SELECT onboarded_at,ai_enabled,home_city,home_lat,home_lon,experience_level FROM settings WHERE user_id=$1",
        [owner],
      )
    ).rows[0];
  const original = await prefs();
  const rooms = async () =>
    (await db.query("SELECT id FROM rooms WHERE user_id=$1 ORDER BY id", [owner])).rows;
  const before = await rooms();
  try {
    await db.query("UPDATE settings SET onboarded_at=NULL,ai_enabled=true WHERE user_id=$1", [owner]);
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto("/onboarding");
    const quick = page.getByRole("button", { name: "Skip setup and add a plant" });
    await expect(quick).toBeVisible();
    await evidence(page, info, "quick-start");
    await interruptAction(page, "/onboarding");
    await quick.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("retry");
    expect((await prefs()).onboarded_at).toBeNull();
    await quick.tap();
    await expect(page).toHaveURL("/plants/new");
    const field = page.getByRole("textbox", { name: "Nickname", exact: true });
    await expect(field).toBeEnabled();
    expect(await prefs()).toMatchObject({
      ai_enabled: false,
      home_city: null,
      home_lat: null,
      home_lon: null,
    });
    expect((await prefs()).onboarded_at).toBeTruthy();
    expect(await rooms()).toEqual(before);
    if (!before.length) await expect(page.getByRole("combobox", { name: "Room" })).toHaveCount(0);
    await field.fill("Balcony basil");
    await evidence(page, info, "quick-plant");
    await field.press("Enter");
    await expect(page.getByRole("heading", { name: "Balcony basil", level: 1 })).toBeVisible();
    const row = await db.query(
      "SELECT id,hero_photo_id FROM plants WHERE user_id=$1 AND nickname='Balcony basil'",
      [owner],
    );
    fixture.ids.push(...row.rows.map((plant) => plant.id));
    expect(row.rows).toEqual([{ id: expect.any(String), hero_photo_id: null }]);
  } finally {
    await db.query(
      "UPDATE settings SET experience_level=$1,home_city=$2,home_lat=$3,home_lon=$4 WHERE user_id=$5",
      [original.experience_level, original.home_city, original.home_lat, original.home_lon, owner],
    );
    await fixture.dispose();
  }
});
