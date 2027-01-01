import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fakePush } from "./push";
import { randomUUID } from "node:crypto";

test.describe("before account controls load", () => {
  test.use({ javaScriptEnabled: false });
  test("account forms cannot send credentials in a URL without JavaScript", async ({ page }) => {
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === "http://127.0.0.1:3409" ? route.continue() : route.abort(),
    );
    for (const path of ["/sign-in", "/sign-up"]) {
      await page.goto(path);
      const form = page.locator("form");
      await expect(form).toHaveAttribute("method", "post");
      await expect(form.getByLabel("Email", { exact: true })).toBeDisabled();
      await expect(form.getByLabel("Password", { exact: true })).toBeDisabled();
      await expect(form.locator('button[type="submit"]')).toBeDisabled();
      // Playwright's text locator ignores noscript even when the browser renders it.
      const notice = form.locator("noscript");
      await expect(notice).toBeVisible();
      expect(await notice.innerText()).toBe("Enable JavaScript to use your Sprig account.");
      const fields = await form.evaluate((element: HTMLFormElement) =>
        Array.from(new FormData(element).keys()),
      );
      expect(fields).toEqual([]);
      expect(new URL(page.url()).search).toBe("");
    }
  });
});

test("multi-user sign-up, protected route and sign-out", async ({ page }, info) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 320, height: 710 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  async function check(slug: string) {
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect.soft(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
    expect.soft(await page.evaluate(() => document.body.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await evidence(page, info, slug + "-320-multi");
  }
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === "http://127.0.0.1:3409" ? route.continue() : route.abort(),
  );
  await fakePush(page);
  await page.goto("/plants");
  await expect(page).toHaveURL(/sign-in/);
  await check("sign-in");
  await page.getByRole("link", { name: "Create account" }).press("Enter");
  await expect(page).toHaveURL(/sign-up/);
  await check("sign-up");
  expect(new URL(page.url()).searchParams.get("redirect")).toBe("/plants");
  await page.getByLabel("Name", { exact: true }).fill("Test gardener");
  await page.getByLabel("Email", { exact: true }).fill(randomUUID() + "@example.test");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill(randomUUID());
  await page.getByRole("button", { name: "Show password" }).tap();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).press("Enter");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Create account" }).click();
  // Following Create account from a protected URL preserves its destination.
  // Entering Today still opens setup. Direct sign-up is covered below.
  await expect(page).toHaveURL(/\/plants$/);
  await page.goto("/");
  await expect(page).toHaveURL(/onboarding/);
  await page.goto("/plants");
  const title = page.getByRole("heading", { level: 1, name: "My garden" });
  await expect(title).toBeVisible();
  expect(await title.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true);
  await expect(page.getByRole("link", { name: "Add plant", exact: true })).toBeVisible();
  await check("garden");
  await page.goto("/settings/notifications");
  await expect(page.getByRole("status").filter({ hasText: /not configured/ })).toBeVisible();
  const signOut = page.getByRole("button", { name: "Sign out" });
  await page.route(
    "**/api/auth/sign-out",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.fulfill({ status: 503, json: { message: "Temporary failure" } });
    },
    { times: 1 },
  );
  await signOut.press("Enter");
  await expect(signOut).toBeDisabled();
  await expect.soft(signOut).toHaveAttribute("aria-busy", "true", { timeout: 500 });
  await expect(signOut).toBeEnabled();
  await expect(page.getByText(/Could not sign out|Sign out failed/).first()).toBeVisible();
  await expect(page).toHaveURL(/settings\/notifications/);
  await page.evaluate(() => localStorage.setItem("test-device", "enabled"));
  const other = await page.context().newPage();
  await fakePush(other);
  await other.setViewportSize({ width: 320, height: 710 });
  await other.goto("/settings");
  await expect(other.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  const settingsSignOut = other.getByRole("button", { name: "Sign out", exact: true });
  await expect(settingsSignOut).toBeVisible();
  await expect(settingsSignOut).toHaveText("Sign out");
  await expect(settingsSignOut).toHaveCount(1);
  await expect(settingsSignOut).toBeInViewport({ ratio: 1 });
  await evidence(other, info, "settings-account-320");
  await settingsSignOut.tap();
  await expect(page).toHaveURL(/sign-in/);
  await expect(other).toHaveURL(/sign-in/);
  await other.close();
  expect(await page.evaluate(() => localStorage.getItem("test-device"))).toBeNull();
  await expect(page).toHaveURL(/sign-in/);
  expect(
    (await page.request.post("/api/import", { headers: { "sec-fetch-site": "same-origin" } })).status(),
  ).toBe(401);
  expect(
    (await page.request.get("/api/export", { headers: { "sec-fetch-site": "same-origin" } })).status(),
  ).toBe(401);
  await page.goto("/settings/backup");
  await expect(page).toHaveURL(/sign-in/);
});

import { browserDatabase, evidence } from "./garden";
import sharp from "sharp";
test("validation, provider failure, session expiry and a second account on one device", async ({ page }) => {
  test.setTimeout(75000);
  await fakePush(page);
  const blocked: string[] = [];
  page.on("requestfailed", (req) => {
    if (req.failure()?.errorText === "csp" && new URL(req.url()).pathname.startsWith("/_next/static"))
      blocked.push(new URL(req.url()).pathname);
  });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === "http://127.0.0.1:3409" ? route.continue() : route.abort(),
  );
  await page.route("**/api/auth/sign-in/social", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 220));
    await route.fulfill({ status: 503, json: { code: "UNAVAILABLE", message: "Fixture failure" } });
  });
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const email = page.getByLabel("Email", { exact: true });
  const password = page.getByLabel("Password", { exact: true });
  const account = randomUUID() + "@example.test",
    secret = randomUUID();
  const create = async (login: string) => {
    await page.goto("/sign-up");
    await page.getByLabel("Name", { exact: true }).fill("Test");
    await email.fill(login);
    await password.fill(secret);
    await button("Create account").click();
    await expect(page).toHaveURL(/onboarding/);
  };
  await page.goto("/calendar?m=2024-02&d=2024-02-29");
  await expect(page).toHaveURL(/sign-in\?redirect=/);
  await button("Sign in").click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(button("Google")).toHaveCount(0);
  await button("GitHub").click();
  await expect(button("Sign in")).toBeDisabled();
  await expect(page.getByText(/GitHub sign-in is unavailable/)).toBeVisible();
  await expect(button("Sign in")).toBeEnabled();
  await create(account);

  const db = await browserDatabase();
  const plant = randomUUID();
  try {
    const {
      rows: [{ id }],
    } = await db.query('SELECT id FROM "user" WHERE email=$1', [account]);
    await db.query("UPDATE settings SET onboarded_at=1,ai_enabled=false WHERE user_id=$1", [id]);
    await db.query("INSERT INTO plants(id,user_id,nickname) VALUES($1,$2,'Private fern')", [plant, id]);
    await page.goto("/plants/" + plant + "?tab=photos");
    const file = page.getByRole("tabpanel", { name: "Photos" }).locator("input[type=file]");
    const bytes = await sharp({ create: { width: 80, height: 80, channels: 3, background: "#318052" } })
      .png()
      .toBuffer();
    await expect(button("Sign out")).toBeVisible();
    await file.setInputFiles({ buffer: Buffer.from("invalid"), name: "fixture.png", mimeType: "image/png" });
    await expect(page.getByRole("tabpanel", { name: "Photos" }).getByRole("alert")).toContainText(
      "Could not store",
    );
    expect((await db.query("SELECT id FROM photos WHERE plant_id=$1", [plant])).rowCount).toBe(0);
    await expect(button("Add photo")).toBeEnabled();
    const transfer = page.waitForResponse(
      (res) => res.request().method() === "POST" && !res.url().includes("/api/auth"),
    );
    await file.setInputFiles({ buffer: bytes, name: "fixture.png", mimeType: "image/png" });
    const transferResponse = await transfer;
    expect(transferResponse.status()).toBe(200);
    await transferResponse.finished();
    expect(blocked).toEqual([]);
    await expect(button("View photo 1")).toBeVisible({ timeout: 15000 });
    const {
      rows: [photo],
    } = await db.query("SELECT id FROM photos WHERE plant_id=$1", [plant]);
    const url = "/api/images/" + plant + "/" + photo.id + "-card.webp";
    const image = await page.request.get(url);
    expect(image.status()).toBe(200);
    expect(image.headers()["cache-control"]).toContain("no-store");
    await page.route("**/api/images/*/*-full.webp", (route) => route.fulfill({ status: 503 }), { times: 1 });
    await button("View photo 1").click({ delay: 140 });
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Retry photo" }).click();
    await expect
      .poll(() => dialog.locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(80);
    await page.keyboard.press("Escape");
    await expect(button("View photo 1")).toBeFocused();
    expect(blocked).toEqual([]);
    await db.query("UPDATE \"session\" SET expires_at=now()-interval '1 day' WHERE user_id=$1", [id]);
    const destination = "/calendar?m=2024-02&d=2024-02-29";
    await page.goto(destination);
    await expect(page).toHaveURL(/sign-in\?redirect=/);
    await email.fill(account);
    await password.fill(secret);
    await button("Sign in").click();
    await expect(page).toHaveURL(/calendar\?m=2024-02&d=2024-02-29/);
    await page.goto("/plants/" + plant + "?tab=timeline");
    await expect(button("Sign out")).toBeVisible();
    await page.getByRole("textbox", { name: "Journal note" }).fill("Private draft");
    await page.evaluate(() => {
      localStorage.setItem("test-device", "enabled");
      window.mockPush.denyRemoval(true);
    });
    await button("Sign out").click();
    await expect(page).toHaveURL(/sign-in\?checkPush=1$/);
    await expect(page.getByRole("alert").filter({ hasText: "Push removal could not be confirmed" })).toBeVisible();
    await create(randomUUID() + "@example.test");
    expect((await page.request.get(url)).status()).toBe(404);
    await page.goto("/plants/" + plant);
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expect(page).toHaveTitle("Page not found · Sprig");
    await page.goto("/plants");
    await expect(page.getByText("Private fern")).toHaveCount(0);
    await expect(page.getByText("Private draft")).toHaveCount(0);
  } finally {
    await db.end();
  }
});

test("account change after expiry clears an open chat and pending setup in another tab", async ({
  page,
  context,
}) => {
  test.setTimeout(45000);
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === "http://127.0.0.1:3409" ? route.continue() : route.abort(),
  );
  const db = await browserDatabase();
  const other = await context.newPage();
  const email = randomUUID() + "@example.test";
  const plant = randomUUID();
  async function signup(account: string) {
    await page.goto("/sign-up");
    await page.getByLabel("Name", { exact: true }).fill("Test");
    await page.getByLabel("Email", { exact: true }).fill(account);
    await page.getByLabel("Password", { exact: true }).fill(randomUUID());
    const submit = page.getByRole("button", { name: "Create account" });
    const response = page.waitForResponse((res) => res.url().endsWith("/api/auth/sign-up/email"));
    await submit.click();
    // The full suite legitimately reaches Better Auth's per-IP sign-up
    // limit. Keep it enabled, verify recovery and honor the server's delay.
    const first = await response;
    if (first.status() === 429) {
      await expect(page.getByText(/Too many attempts/)).toBeVisible();
      await expect(submit).toBeEnabled();
      const seconds = Number(first.headers()["x-retry-after"]);
      expect(seconds).toBeGreaterThan(0);
      expect(seconds).toBeLessThanOrEqual(10);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      await submit.click();
    }
    await expect(page).toHaveURL(/onboarding/);
  }
  try {
    await signup(email);
    const {
      rows: [{ id }],
    } = await db.query('SELECT id FROM "user" WHERE email=$1', [email]);
    await db.query("UPDATE settings SET onboarded_at=1,ai_enabled=true WHERE user_id=$1", [id]);
    await db.query("INSERT INTO plants(id,user_id,nickname) VALUES($1,$2,'First fern')", [plant, id]);
    await db.query(
      "INSERT INTO provider_credentials(id,user_id,provider,label,base_url,default_model) VALUES($1,$2,'ollama-local','Fixture','http://127.0.0.1:11439/api','fixture')",
      [randomUUID(), id],
    );
    await other.goto("/plants/" + plant);
    await other.getByRole("button", { name: "Ask Sprig · Chat about First fern" }).click();
    const message = other.getByRole("textbox", { name: "Message", exact: true });
    await message.fill("A private unsent question");
    await other.evaluate(() => sessionStorage.setItem("sprig-setup", "draft"));
    await db.query("UPDATE \"session\" SET expires_at=now()-interval '1 day' WHERE user_id=$1", [id]);
    await signup(randomUUID() + "@example.test");
    await other.bringToFront();
    await expect(other).toHaveURL(/\/plants$/);
    await expect(other.getByRole("heading", { name: "My garden", level: 1 })).toBeVisible();
    await expect(message).toHaveCount(0);
    await expect(other.getByText("First fern")).toHaveCount(0);
    expect(await other.evaluate(() => sessionStorage.getItem("sprig-setup"))).toBeNull();
    await other.goto("/plants/" + plant);
    await expect(other.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expect(other).toHaveTitle("Page not found · Sprig");
  } finally {
    await other.close();
    await db.end();
  }
});
