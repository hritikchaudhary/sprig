import { test, expect } from "@playwright/test";
import JSZip from "jszip";
import { randomUUID } from "node:crypto";
import { fixtureGarden, evidence } from "./garden";

test("a ZIP above the proxy default can be previewed without replacing data", async ({ page }) => {
  const fixture = await fixtureGarden(page, { name: "Reed" });
  try {
    const headers = { "sec-fetch-site": "same-origin" };
    expect(
      (await page.request.post("/api/import", { headers: { "sec-fetch-site": "cross-site" } })).status(),
    ).toBe(403);
    const exported = await page.request.get("/api/export", { headers });
    expect(exported.status()).toBe(200);
    const zip = await JSZip.loadAsync(await exported.body());
    const data = JSON.parse(await zip.file("plants.json")!.async("string"));
    data.notes.push(
      ...Array.from({ length: 240 }, () => ({
        id: randomUUID(),
        plantId: fixture.ids[0],
        userId: fixture.owner,
        body: "x".repeat(46000),
        photoId: null,
        occurredAt: 123,
        createdAt: 456,
      })),
    );
    zip.file("plants.json", JSON.stringify(data));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    expect(buffer.byteLength).toBeGreaterThan(10 * 1024 * 1024);
    const response = await page.request.post("/api/import", {
      headers,
      multipart: {
        file: { name: "large.zip", mimeType: "application/zip", buffer },
      },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).data.counts.notes).toBe(data.notes.length);
    expect((await fixture.db.query("SELECT * FROM notes WHERE plant_id=$1", [fixture.ids[0]])).rowCount).toBe(
      0,
    );
  } finally {
    await fixture.dispose();
  }
});

test("rejected selection and restore cancellation leave records unchanged", async ({ page }, info) => {
  const fixture = await fixtureGarden(page, { name: "Silver fern" });
  try {
    await page.goto("/settings/backup");
    const input = page.getByRole("main").locator('input[type="file"]');
    const bad = { name: "broken.zip", mimeType: "application/zip", buffer: Buffer.from("not a ZIP") };
    await input.setInputFiles(bad);
    const error = page.getByRole("status").filter({ hasText: "Unreadable" });
    await expect(error).toBeVisible();
    await page.getByRole("button", { name: "Retry check" }).click();
    await expect(error).toBeVisible();
    const response = await page.request.get("/api/export", { headers: { "sec-fetch-site": "same-origin" } });
    const good = { name: "complete.zip", mimeType: "application/zip", buffer: await response.body() };
    await input.setInputFiles(good);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(dialog).toContainText(/wishlist/i);
    await expect(dialog).toContainText(/photos/i);
    await expect(dialog).toContainText("Replacing 1 plant and 0 photos");
    await expect(dialog).toContainText("This ZIP contains no photos.");
    await expect(dialog).toContainText("No saved location. Weather lookups will be off.");
    await evidence(page, info, "restore-review");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Choose backup ZIP" })).toBeFocused();
    const rows = async () => fixture.db.query("SELECT nickname FROM plants WHERE id=$1", [fixture.ids[0]]);
    expect((await rows()).rowCount).toBe(1);
    await input.setInputFiles(good);
    await expect(dialog).toBeVisible();
    await page.route(
      "**/api/import",
      (route) => route.fulfill({ status: 503, json: { ok: false, error: "Storage unavailable. Retry." } }),
      { times: 1 },
    );
    await dialog.getByRole("button", { name: "Replace garden" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Storage unavailable. Retry.");
    await expect(dialog.getByRole("button", { name: "Replace garden" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect((await rows()).rowCount).toBe(1);
    await evidence(page, info, "restore-cancel");
  } finally {
    await fixture.dispose();
  }
});

test("a replacement cannot erase newer edits and the same ZIP can be reviewed again", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { name: "Lavender" });
  try {
    await page.setViewportSize({ width: 320, height: 690 });
    await page.goto("/settings/backup");
    const response = await page.request.get("/api/export", { headers: { "sec-fetch-site": "same-origin" } });
    expect(response.status()).toBe(200);
    const zip = await JSZip.loadAsync(await response.body());
    const incoming = JSON.parse(await zip.file("plants.json")!.async("string"));
    Object.assign(incoming.settings[0], { homeCity: "Greenhouse", homeLat: 0, homeLon: 0 });
    zip.file("plants.json", JSON.stringify(incoming));
    const input = page.getByRole("main").locator('input[type="file"]');
    await input.setInputFiles({
      name: "weather.zip",
      mimeType: "application/zip",
      buffer: await zip.generateAsync({ type: "nodebuffer" }),
    });
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    // Keep all inventory counts constant, as a concurrent edit in another tab would.
    const id = fixture.ids[0];
    await fixture.db.query("UPDATE plants SET nickname='A later edit' WHERE id=$1", [id]);
    const result = page.waitForResponse((res) => res.url().endsWith("/api/import"));
    await dialog.getByRole("button", { name: "Replace garden" }).click();
    expect((await result).status()).toBe(409);
    await expect(page.getByRole("status").filter({ hasText: /garden changed/i })).toBeVisible();
    const retry = page.getByRole("button", { name: "Retry check" });
    await expect(retry).toBeFocused();
    await retry.press("Enter");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(dialog).toContainText(/Greenhouse.*Open-Meteo/);
    await expect(dialog).toContainText("weather.zip");
    for (const name of ["Cancel", "Export first", "Replace garden"]) {
      await expect(dialog.getByRole("button", { name })).toBeInViewport({ ratio: 0.99 });
    }
    const onTop = (text: string) =>
      dialog
        .getByText(text, { exact: false })
        .first()
        .evaluate((node) => {
          const { left, top, width, height } = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(left + width / 2, top + height / 2));
        });
    await expect.poll(() => onTop("Greenhouse")).toBe(true);
    await evidence(page, info, "restore-weather-320");
    await page.keyboard.press("End");
    await expect.poll(() => onTop("Wishlist")).toBe(true);
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    const { rows } = await fixture.db.query("SELECT nickname FROM plants WHERE id=$1", [id]);
    expect(rows).toEqual([{ nickname: "A later edit" }]);
  } finally {
    await fixture.dispose();
  }
});
