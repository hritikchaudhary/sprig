import sharp from "sharp";
import { test, expect } from "@playwright/test";
import { interruptAction, fixtureGarden, evidence } from "./garden";
import { randomUUID } from "node:crypto";

test("AI off, model discovery, connection tests, atomic fallback order and auto-tune preferences", async ({
  page,
}, info) => {
  test.setTimeout(80000);
  const fixture = await fixtureGarden(page, { count: 0 });
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const toggle = (name: string) => page.getByRole("switch", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const target = "/settings/providers";
  const provider = dialog.getByRole("combobox", { name: "Provider", exact: true });
  const url = dialog.getByRole("textbox", { name: "Base URL" });
  const label = dialog.getByRole("textbox", { name: "Display label" });
  const model = dialog.getByLabel("Model", { exact: true });
  const source = "http://127.0.0.1:11439/api";
  const db = fixture.db;
  const providers = () =>
    db.query("SELECT label,enabled FROM provider_credentials WHERE user_id=$1 ORDER BY label", [
      fixture.owner,
    ]);
  const order = async () =>
    (
      await db.query(
        "SELECT c.label FROM provider_routing r JOIN provider_credentials c ON r.credential_id=c.id WHERE r.user_id=$1 AND r.call_site='identifyPlant' ORDER BY position",
        [fixture.owner],
      )
    ).rows.map((r) => r.label);
  const settings = async () =>
    (
      await db.query(
        "SELECT auto_optimize_enabled AS enabled,auto_optimize_day AS day,auto_optimize_at AS time FROM settings WHERE user_id=$1",
        [fixture.owner],
      )
    ).rows[0];
  const original = await settings();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(target);
    const ai = toggle("Enable AI tools");
    await expect(ai).not.toBeChecked();
    await expect(button("Add")).toHaveCount(0);
    await ai.press("Space");
    await expect(button("Add")).toBeEnabled();
    await expect(page.getByText("No providers yet.")).toBeVisible();
    await button("Add").click();
    await provider.selectOption("openai-compatible");
    await dialog.getByLabel("API key").fill(randomUUID());
    await url.fill("http://127.0.0.1:11439/api");
    await expect(model).toHaveRole("textbox");
    await model.fill("stale");
    await button("Test").click();
    await expect(dialog.getByRole("status")).toContainText("Connection failed");
    await provider.selectOption("ollama-local");
    await expect(dialog.getByLabel("API key")).toHaveCount(0);
    await expect(model).not.toHaveValue("stale");
    await expect(url).toHaveValue("");
    await expect(dialog.getByText("Connection failed")).toHaveCount(0);
    await url.fill(source);
    await label.fill("Leaf");
    await button("Load models").click();
    await dialog.getByRole("combobox", { name: "Model", exact: true }).selectOption("fixture");
    await button("Test").click();
    await expect(dialog.getByRole("status")).toContainText("Connection OK");
    await expect(dialog.getByRole("status")).toContainText("Photos were not tested");
    await label.fill("Leaf A");
    await expect(dialog.getByText("Connection OK")).toHaveCount(0);
    await button("Type manually").click();
    await model.fill("fixture");
    await evidence(page, info, "provider");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(toggle("Enable Leaf A")).toBeChecked();
    await button("Test Leaf A").click();
    await expect(page.getByText("Connection OK", { exact: true }).first()).toBeVisible();
    await toggle("Enable Leaf A").click();
    await expect(toggle("Enable Leaf A")).not.toBeChecked();
    await toggle("Enable Leaf A").click();
    await expect(toggle("Enable Leaf A")).toBeChecked();
    await button("Add").click();
    await provider.selectOption("ollama-local");
    await url.fill(source);
    await label.fill("Leaf A");
    await button("Type manually").click();
    await model.fill("fixture");
    await model.press("Enter");
    await expect(dialog.getByRole("alert")).toContainText("different provider label");
    await label.fill("Leaf B");
    await model.press("Enter");
    await expect(dialog).toHaveCount(0);
    expect((await providers()).rowCount).toBe(2);
    await button("Edit Leaf B").click();
    await label.fill("Discard this");
    await page.keyboard.press("Escape");
    await button("Cancel").click();
    await expect(label).toHaveValue("Discard this");
    await page.keyboard.press("Escape");
    await button("Discard").click();
    await expect(dialog).toHaveCount(0);
    await button(/Provider order by feature/).click();
    const add = page.getByRole("combobox", { name: "Add fallback for Plant identification" });
    expect(await add.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight))).toBeGreaterThanOrEqual(
      32,
    );
    await add.selectOption({ label: "Leaf A" });
    const up = button("Move Leaf A up for Plant identification");
    await expect(up).toBeDisabled();
    await expect(add).toHaveCount(0);
    await expect(button("Add Leaf A for Plant identification")).toHaveCount(0);
    await button("Add Leaf B for Plant identification").click();
    await expect(add).toHaveCount(0);
    const down = button("Move Leaf B down for Plant identification");
    await expect(down).toBeDisabled();
    const move = button("Move Leaf B up for Plant identification");
    await expect(move).toBeEnabled();
    expect(await order()).toEqual(["Leaf A", "Leaf B"]);
    await interruptAction(page, target);
    await move.click();
    await expect(page.getByRole("status").filter({ hasText: "Could not save the order" })).toBeVisible();
    expect(await order()).toEqual(["Leaf A", "Leaf B"]);
    await move.click();
    await expect(down).toBeEnabled();
    expect(await order()).toEqual(["Leaf B", "Leaf A"]);
    await expect(page.locator(".sprig-toast").filter({ hasText: "Fallback order saved" })).toHaveCount(1);
    await evidence(page, info, "routing");
    await button("Remove Leaf A from Plant identification").click();
    await expect(up).toHaveCount(0);
    expect(await order()).toEqual(["Leaf B"]);
    await button("Delete Leaf B").click();
    await expect(dialog).toContainText("Plant identification");
    await button("Delete").click();
    await expect(dialog).toHaveCount(0);
    await expect(button("Delete Leaf A")).toBeVisible();
    await expect(button("Delete Leaf B")).toHaveCount(0);
    expect((await providers()).rows.map((row) => row.label)).toEqual(["Leaf A"]);
    expect(await order()).toEqual([]);
    const tuning = toggle("Weekly auto-optimize");
    await tuning.click();
    await page.getByRole("combobox", { name: "Day", exact: true }).selectOption("5");
    await page.getByLabel("Time", { exact: true }).fill("18:23");
    await expect.poll(settings).toEqual({ enabled: true, day: 5, time: "18:23" });
    await tuning.press("Space");
    await expect.poll(settings).toEqual({ enabled: false, day: 5, time: "18:23" });
    await button("Delete Leaf A").click();
    await button("Delete").click();
    await expect(page.getByText("No providers yet.")).toBeVisible();
    await expect(button("Add")).toBeFocused();
    await ai.click();
    await expect(button("Add")).toHaveCount(0);
    await expect(ai).not.toBeChecked();
  } finally {
    await db.query("DELETE FROM provider_credentials WHERE user_id=$1 AND label IN ('Leaf A','Leaf B')", [
      fixture.owner,
    ]);
    await db.query(
      "UPDATE settings SET auto_optimize_enabled=$1,auto_optimize_day=$2,auto_optimize_at=$3 WHERE user_id=$4",
      [original.enabled, original.day, original.time, fixture.owner],
    );
    await fixture.dispose();
  }
});

test("provider editing discards late model lists, keeps masked keys and restores keyboard focus", async ({
  page,
}) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  const path = "/settings/providers";
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const key = dialog.getByLabel("API key");
  const url = dialog.getByLabel("Base URL");
  const label = dialog.getByLabel("Display label");
  const model = dialog.getByLabel("Model", { exact: true });
  const synthetic = randomUUID();
  // TEST-NET-1. The standalone fixture intercepts fetch before any network I/O.
  const origin = "https://192.0.2.1";
  const credentials = async () =>
    (
      await fixture.db.query(
        "SELECT api_key_ciphertext AS stored,label FROM provider_credentials WHERE user_id=$1 AND provider='openai-compatible'",
        [fixture.owner],
      )
    ).rows;
  try {
    await fixture.db.query("UPDATE settings SET ai_enabled=true WHERE user_id=$1", [fixture.owner]);
    await page.goto(path);
    await button("Add").press("Enter");
    await dialog.getByLabel("Provider", { exact: true }).selectOption("openai-compatible");
    await label.fill("Seedling");
    await key.fill(synthetic);
    await url.fill(origin + "/slow");
    const started = page.waitForRequest("**/api/providers/models");
    const aborted = page.waitForEvent("requestfailed", {
      predicate: (request) => new URL(request.url()).pathname === "/api/providers/models",
      timeout: 8000,
    });
    await button("Load models").click();
    await started;
    await url.fill(origin + "/v1");
    await expect(model).toHaveRole("textbox");
    await model.fill("manual");
    await aborted;
    await expect(model).toHaveValue("manual");
    await button("Load models").click();
    await dialog.getByRole("combobox", { name: "Model", exact: true }).selectOption("fixture");
    await expect(model.locator("option", { hasText: "outdated" })).toHaveCount(0);
    await button("Type manually").click();
    await expect(model).toHaveValue("fixture");
    await model.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(button("Add")).toBeFocused();
    const [saved] = await credentials();
    expect(!!saved?.stored && !saved.stored.includes(synthetic)).toBe(true);
    await page.reload();
    expect((await page.content()).includes(synthetic)).toBe(false);
    await button("Edit Seedling").press("Enter");
    expect((await key.inputValue()).length).toBe(0);
    await expect(key).toHaveAttribute("placeholder", /•+.*leave blank/);
    await button("Load models").click();
    await expect(button("Reload models")).toBeVisible();
    await expect(model).toHaveValue("fixture");
    expect((await key.inputValue()).length).toBe(0);
    await label.fill("Sprout");
    await url.fill(origin + "/other");
    await button("Save changes").click();
    await expect(dialog.getByRole("alert")).toContainText("new key");
    expect((await credentials())[0]?.label).toBe("Seedling");
    await url.fill(origin + "/v1");
    await button("Save changes").click();
    await expect(dialog).toHaveCount(0);
    await expect(button("Edit Sprout")).toBeFocused();
    const [updated] = await credentials();
    expect(updated.stored === saved.stored).toBe(true);
    expect(updated.label).toBe("Sprout");
  } finally {
    await fixture.db.query(
      "DELETE FROM provider_credentials WHERE user_id=$1 AND provider='openai-compatible'",
      [fixture.owner],
    );
    await fixture.dispose();
  }
});

test("provider setup and settings offer model choices and provider-specific key links", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const f = await fixtureGarden(page, { count: 0 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const links = [
    ["ollama-cloud", "Ollama Cloud", "https://ollama.com/settings/keys"],
    ["openai", "OpenAI", "https://platform.openai.com/api-keys"],
    ["anthropic", "Anthropic (Claude)", "https://platform.claude.com/keys/api-keys"],
    ["google", "Google (Gemini)", "https://aistudio.google.com/apikey"],
  ] as const;
  try {
    await f.db.query("UPDATE settings SET onboarded_at=NULL,ai_enabled=true WHERE user_id=$1", [f.owner]);
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto("/onboarding");
    await button("Skip location").click();
    await button("Continue").click();
    await button("Continue").click();
    await button("Use my own AI provider").click();
    for (const setup of [true, false]) {
      if (!setup) {
        await f.db.query("UPDATE settings SET onboarded_at=1 WHERE user_id=$1", [f.owner]);
        await page.goto("/settings/providers");
        await button("Add").click();
      }
      const panel = setup ? page.getByRole("main") : page.getByRole("dialog");
      if (!setup) {
        // During the sheet translation Chromium can report a fractional
        // bounding box. Measure the settled controls at full precision.
        await panel.evaluate(async (element) => {
          await Promise.all(element.getAnimations().map((animation) => animation.finished));
        });
      }
      const provider = panel.getByRole("combobox", { name: "Provider", exact: true });
      const select = async (value: string, label: string) => {
        await provider.selectOption({ label });
        await expect(provider).toHaveValue(value);
      };
      const model = panel.getByRole("combobox", { name: setup ? "Default model" : "Model", exact: true });
      const keyLink = panel.getByRole("link", { name: /Get API key/ });
      for (const [value, label, href] of links) {
        await select(value, label);
        await expect(model).toBeVisible();
        expect((await model.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        expect((await provider.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await expect(model.locator("option")).not.toHaveCount(0);
        await expect(keyLink).toHaveAttribute("href", href);
        await expect(keyLink).toHaveAttribute("rel", /noreferrer/);
        await expect(keyLink).toHaveAttribute("target", "_blank");
        await expect(button("Load models")).toBeDisabled();
      }
      await evidence(page, info, setup ? "setup-keys" : "settings-keys");
      await select("openai-compatible", "OpenAI-compatible (custom)");
      const url = panel.getByLabel("Base URL", { exact: true });
      await url.fill("https://openrouter.ai/api/v1");
      await expect(keyLink).toHaveAttribute("href", "https://openrouter.ai/settings/keys");
      await url.fill("https://openrouter.ai.example.test/v1");
      await expect(keyLink).toHaveCount(0);
      await url.fill("https://192.0.2.1/v1");
      await panel.getByLabel("API key", { exact: true }).fill(randomUUID());
      await button("Load models").click();
      await model.selectOption("fixture");
      await expect(model).toHaveValue("fixture");
      await select("ollama-local", "Local Ollama");
      await expect(keyLink).toHaveCount(0);
      await expect(panel.getByLabel("API key", { exact: true })).toHaveCount(0);
      await expect(model).toHaveValue("");
      await url.fill("http://127.0.0.1:11439/api");
      await button("Load models").press("Enter");
      await model.selectOption("fixture");
      await expect(model).toHaveValue("fixture");
      await button("Type manually").press("Enter");
      await expect(
        panel.getByRole("textbox", { name: setup ? "Default model" : "Model", exact: true }),
      ).toHaveValue("fixture");
      await button("Choose from list").click();
      await expect(model).toHaveValue("fixture");
      await evidence(page, info, setup ? "setup-models" : "settings-models");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    expect(
      (await f.db.query("SELECT id FROM provider_credentials WHERE user_id=$1", [f.owner])).rowCount,
    ).toBe(0);
  } finally {
    await f.dispose();
  }
});

test("vision selection survives editing and identification keeps a draft across provider failures", async ({
  page,
}, info) => {
  const f = await fixtureGarden(page, { count: 0 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const panel = page.getByRole("dialog");
  const vision = panel.getByLabel("Vision model", { exact: true });
  const state = async () =>
    (
      await f.db.query(
        "SELECT default_model,vision_model FROM provider_credentials WHERE label='Lens' AND user_id=$1",
        [f.owner],
      )
    ).rows[0];
  try {
    await f.db.query("UPDATE settings SET ai_enabled=true WHERE user_id=$1", [f.owner]);
    await page.goto("/settings/providers");
    await button("Add").tap();
    await panel.getByLabel("Provider", { exact: true }).selectOption("ollama-local");
    await panel.getByLabel("Base URL").fill("http://127.0.0.1:11439/api");
    await panel.getByLabel("Display label").fill("Lens");
    await button("Load models").press("Enter");
    await panel.getByLabel("Model", { exact: true }).selectOption("fixture-text");
    await expect(vision.locator('option[value="fixture-text"]')).toHaveCount(0);
    await expect(vision.locator('option[value="fixture"]')).toHaveCount(1);
    await expect(panel.getByText(/does not accept photos/)).toBeVisible();
    await evidence(page, info, "photo-models");
    await vision.selectOption("fixture-vision");
    await expect(panel.getByText(/does not accept photos/)).toHaveCount(0);
    await panel.getByRole("button", { name: "Add", exact: true }).tap();
    await expect(panel).toHaveCount(0);
    await page.reload();
    await button("Edit Lens").press("Enter");
    await expect(vision).toHaveValue("fixture-vision");
    await button("Type vision model manually").press("Enter");
    await expect(vision).toBeFocused();
    await vision.fill("fixture-text");
    await button("Save changes").click();
    await expect(panel).toHaveCount(0);
    expect(await state()).toEqual({ default_model: "fixture-text", vision_model: "fixture-text" });
    await page.goto("/plants/new");
    const chooser = page.waitForEvent("filechooser");
    await button("Pick from library").click();
    await (
      await chooser
    ).setFiles({
      name: "leaf.png",
      mimeType: "image/png",
      buffer: await sharp({ create: { width: 100, height: 100, channels: 3, background: "#245923" } })
        .png()
        .toBuffer(),
    });
    await expect(page.getByRole("alert").filter({ hasText: "vision model" })).toBeVisible();
    await expect(page.getByText("Synthetic private diagnostic")).toHaveCount(0);
    const nickname = page.getByRole("textbox", { name: "Nickname", exact: true });
    await nickname.fill("Little fern");
    for (const [id, hint] of [
      ["fixture-limit", "usage limit"],
      ["fixture-invalid", "unreadable"],
      ["fixture-empty", "No match"],
      ["fixture-vision", "Low confidence"],
    ]) {
      await f.db.query("UPDATE provider_credentials SET vision_model=$1 WHERE user_id=$2 AND label='Lens'", [
        id,
        f.owner,
      ]);
      await button("Retry identification").tap();
      await expect(page.getByRole("alert").filter({ hasText: hint })).toBeVisible();
      if (id === "fixture-limit") {
        const { rows } = await f.db.query(
          "SELECT model, error_message FROM audit_log WHERE user_id=$1 AND call_site='identifyPlant' ORDER BY created_at DESC LIMIT 1",
          [f.owner],
        );
        expect(rows).toEqual([{ model: "fixture-limit", error_message: "429" }]);
        await expect(page.getByText("Synthetic private diagnostic")).toHaveCount(0);
        await evidence(page, info, "identify-retry");
        const activity = page.context().waitForEvent("page");
        await page.getByRole("link", { name: /AI activity/ }).tap();
        const log = await activity;
        await expect(log.getByRole("heading", { name: "AI activity" })).toBeVisible();
        const identification = log
          .getByRole("listitem")
          .filter({ hasText: "Plant identification" })
          .filter({ hasText: "fixture-limit" });
        await expect(identification).toHaveCount(1);
        await expect(identification.getByText(/usage limit/)).toBeVisible();
        await expect(log.getByText("Synthetic private diagnostic")).toHaveCount(0);
        await log.close();
      }
      if (id !== "fixture-vision") {
        await expect(nickname).toHaveValue("Little fern");
        await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible();
      }
    }
    await page.getByRole("button", { name: /Fixture fern/ }).tap();
    await button("Continue").press("Enter");
    await expect(nickname).toHaveValue("Little fern");
    await nickname.clear();
    await button("Back").click();
    await button("Continue").click();
    await expect(nickname).toHaveValue("Fern");
    expect(await state()).toEqual({ default_model: "fixture-text", vision_model: "fixture-vision" });
  } finally {
    await f.db.query("DELETE FROM provider_credentials WHERE user_id=$1 AND label='Lens'", [f.owner]);
    await f.dispose();
  }
});
