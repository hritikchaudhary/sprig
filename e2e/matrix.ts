import { test as base, expect, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { evidence, fixtureGarden } from "./garden";

async function audit(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  const issues = violations.flatMap((rule) =>
    rule.nodes.map((node) => [rule.id, node.target.join(" "), node.failureSummary]),
  );
  expect.soft(issues, "Accessibility on " + name).toEqual([]);
}

async function locationCheck(page: Page, name: string) {
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page).toHaveTitle(/.+ · Sprig$/);
  await expect(page.locator('a[aria-current="page"]:visible')).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveAttribute("id", "main");
  const overflow = await page.getByRole("main").evaluate((main) => main.scrollWidth - main.clientWidth);
  expect.soft(overflow, "Horizontal overflow on " + name).toBeLessThanOrEqual(1);
}

async function reachable(control: Locator) {
  await control.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect
    .poll(
      () =>
        control.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          const top = document.elementFromPoint(x + width / 2, y + height / 2);
          if (width >= 24 && height >= 24 && el.contains(top)) return true;
          return [
            x,
            y,
            width,
            height,
            top?.tagName,
            top?.closest("header,nav,footer")?.tagName,
            window.scrollY,
            document.documentElement.scrollHeight,
          ];
        }),
      { message: "Target reachable above fixed navigation: " + control },
    )
    .toBe(true);
}

// Each viewport or route starts with its own garden and browser context.
// Playwright runs fixture teardown even when a page or axe scan times out.
const test = base.extend<{ portrait: string; plantId: string }>({
  plantId: async ({ page }, runTest) => {
    const { ids, dispose } = await fixtureGarden(page);
    try {
      await runTest(ids[0]);
    } finally {
      await dispose();
    }
  },
  portrait: async ({ page }, runTest) => {
    const { db, ids, owner, dispose } = await fixtureGarden(page, {
      ai: true,
      name: "Queen of the winter garden",
    });
    const species = randomUUID();
    const target = "/plants/" + ids[0];
    try {
      await db.query(
        "INSERT INTO species(id,canonical_name,toxicity) VALUES($1,$2,'Safe for humans but toxic to cats')",
        [species, "Selenicereus grandiflorus subsp. grandiflorus ‘Moonlit conservatory’"],
      );
      await db.query("UPDATE plants SET species_id=$1 WHERE id=$2", [species, ids[0]]);
      await db.query("INSERT INTO notes(id,user_id,plant_id,occurred_at,body) VALUES($1,$2,$3,$4,$5)", [
        randomUUID(),
        owner,
        ids[0],
        Date.now(),
        "A bud opened under the newest leaf.",
      ]);
      await page.goto(target + "?tab=photos");
      const upload = page.getByRole("tabpanel", { name: "Photos" }).locator("input[type=file]");
      // Synthetic high and low luminance swatches exercise the hero text overlay.
      const data = Buffer.from(
        '<svg viewBox="0 0 480 600" width="480" height="600" xmlns="http://www.w3.org/2000/svg"><rect width="480" height="600" fill="#fefefe"/><path fill="#17241d" d="M235 0H480V600H190Z"/><ellipse fill="#4e9464" cx="214" cy="296" rx="140" ry="202"/></svg>',
      );
      await upload.setInputFiles({
        name: "leaf.png",
        mimeType: "image/png",
        buffer: await sharp(data).png().toBuffer(),
      });
      await expect(page.getByRole("button", { name: "View photo 1", exact: true })).toBeVisible();
      await runTest(target);
    } finally {
      try {
        await db.query("DELETE FROM species WHERE id=$1", [species]);
      } finally {
        await dispose();
      }
    }
  },
});

for (const [width, height, colorScheme, zoom] of [
  [320, 720, "light", 1],
  [390, 844, "dark", 1],
  [768, 990, "light", 1],
  [1440, 900, "dark", 1],
  [780, 1160, "light", 2],
] as const) {
  const suffix = zoom === 1 ? width + "-" + colorScheme : "layout-zoom-200";
  test(
    "Garden, all five tabs and daily controls fit at " + suffix,
    async ({ page, portrait: target }, info) => {
      test.setTimeout(60000);
      const button = (name: string | RegExp) =>
        page.getByRole("button", { name, exact: typeof name === "string" });
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      for (const [route, slug] of [
        ["/plants", "garden"],
        ["/", "today"],
        ["/calendar", "calendar"],
        ["/settings", "settings"],
        [target, "overview"],
      ]) {
        await page.goto(route);
        if (zoom === 2) await page.evaluate(() => (document.documentElement.style.zoom = "2"));
        if (route === target)
          await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
        if (route === "/plants") {
          const title = page.getByRole("heading", { name: "My garden", level: 1 });
          await expect(page.getByRole("link", { name: /Queen of the winter garden/ })).toBeVisible();
          expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          await reachable(page.getByRole("link", { name: "Add plant", exact: true }));
        }
        if (route === "/settings") {
          await expect(page.getByRole("main").getByText(/open source \(MIT\)/)).toBeVisible();
          await expect(page.getByRole("link", { name: "Source code" })).toHaveAttribute(
            "href",
            process.env.NEXT_PUBLIC_SOURCE_URL?.trim() || "https://github.com/hritikchaudhary/sprig",
          );
          await expect(page.getByRole("link", { name: "Twemoji" })).toHaveAttribute(
            "href",
            "https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/1fab4.svg",
          );
          await expect(page.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute(
            "href",
            "https://creativecommons.org/licenses/by/4.0/",
          );
        }
        await locationCheck(page, slug + "-" + suffix);
        await evidence(page, info, slug + "-" + suffix);
        if (width === 320 || width === 390) await audit(page, slug + "-" + suffix);
      }
      for (const tab of ["Overview", "Timeline", "Care", "Photos", "Info"]) {
        const trigger = page.getByRole("tab", { name: tab, exact: true });
        await reachable(trigger);
        await trigger.press("Enter");
        const panel = page.getByRole("tabpanel", { name: tab, exact: true });
        await expect(panel).toBeVisible();
        if (tab === "Overview") await reachable(button("Pick from library"));
        if (tab === "Timeline") await reachable(button(/Delete note /));
        if (tab === "Photos") await reachable(button("View photo 1"));
        if (tab === "Info") await expect(panel.getByText(/Safe for humans but toxic to cats/)).toBeVisible();
        await locationCheck(page, tab + "-" + suffix);
        if (width === 320 || width === 390) await audit(page, tab + "-" + suffix);
        await trigger.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await evidence(page, info, "tab-" + tab.toLowerCase() + "-" + suffix);
      }
      const chat = button(/Chat about/);
      await chat.click();
      await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
      await reachable(button("Close chat"));
      if (width === 320 || width === 390) await audit(page, "chat-" + suffix);
      await evidence(page, info, "chat-ready-" + suffix);
      await page.keyboard.press("Escape");
      await expect(chat).toBeFocused();
    },
  );
}

for (const pattern of [
  "/plants/list",
  "/plants/rooms",
  "/plants/wishlist",
  "/plants/new",
  "/plants/:id/edit",
  "/settings/profile",
  "/settings/rooms",
  "/settings/notifications",
  "/settings/providers",
  "/settings/backup",
  "/settings/audit",
]) {
  test(
    "keyboard skip, Settings and alternate routes in both themes at " + pattern,
    async ({ page, plantId }, info) => {
      await page.setViewportSize({ width: 320, height: 720 });
      const route = pattern.replace(":id", plantId);
      const slug = route.endsWith("/edit") ? "edit" : route.slice(1).replace("/", "-");
      await page.goto(route);
      await locationCheck(page, slug);
      await page.getByRole("link", { name: "Skip to main content" }).press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await audit(page, slug + "-" + colorScheme);
        await evidence(page, info, slug + "-" + colorScheme + "-320");
      }
    },
  );
}
