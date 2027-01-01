import { test, expect, type Page } from "@playwright/test";
import { interruptAction, fixtureGarden, evidence } from "./garden";

function button(page: Page, name: string | RegExp) {
  return page.getByRole("button", { name, exact: typeof name === "string" });
}
const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

async function garden(page: Page) {
  const fixture = await fixtureGarden(page, { count: 5 });
  const { db, owner, ids } = fixture;
  const {
    rows: [room],
  } = await db.query(
    "INSERT INTO rooms(id,user_id,name) VALUES(gen_random_uuid(),$1,'Window') RETURNING id",
    [owner],
  );
  const species: string[] = [];
  const names = ["Thyme", "Fern Jade", "Fern Willow", "Fern Jade archived", "Fern Mint"];
  const scores = [30, 75, 40, 80, 91];
  for (const [index, id] of ids.entries()) {
    const {
      rows: [row],
    } = await db.query(
      "INSERT INTO species(id,canonical_name,toxicity) VALUES(gen_random_uuid(),$1,$2) RETURNING id",
      [
        index === 2 ? "Longifolia" + "a".repeat(140) : "Botanical " + id,
        ["Not safe for pets", "Safe for humans but toxic to cats", "Safe for humans", null, "Pet-safe"][
          index
        ],
      ],
    );
    species.push(row.id);
    await db.query(
      "UPDATE plants SET nickname=$1,species_id=$2,room_id=$3,archived_at=$4,created_at=$5,health_score=$6,updated_at=$7 WHERE id=$8",
      [
        names[index],
        row.id,
        index === 0 ? null : room.id,
        index === 3 ? Date.now() : null,
        1000 + index,
        scores[index],
        500 - index,
        id,
      ],
    );
  }
  return {
    ...fixture,
    room: room.id,
    async dispose() {
      await db.query("DELETE FROM rooms WHERE id=$1", [room.id]);
      await db.query("DELETE FROM species WHERE id=ANY($1)", [species]);
      await fixture.dispose();
    },
  };
}

test("Garden combines search with staged filters, Back, IME, archive and alternate views", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const fixture = await garden(page);
  const { room, ids } = fixture;
  const search = page.getByRole("searchbox", { name: "Search your garden" });
  const filter = button(page, /^Filter/);
  const link = (name: string) => page.getByRole("link", { name, exact: true });
  const card = (index: number) => page.locator('main a[href="/plants/' + ids[index] + '"]');
  try {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto("/plants");
    await expect(page.getByRole("heading", { name: "My garden", exact: true })).toBeVisible();
    await expect(card(2)).toHaveCount(1);
    await expect(card(2)).toBeVisible();
    await evidence(page, info, "garden-320");
    await search.dispatchEvent("compositionstart");
    await search.fill("フェ");
    await page.waitForTimeout(380);
    expect(params(page)).toEqual({});
    await search.fill("Fern");
    await search.dispatchEvent("compositionend");
    await search.press("Enter");
    await expect.poll(() => params(page)).toEqual({ q: "Fern" });
    await filter.click();
    await button(page, "Room and safety").click();
    await button(page, /Window/).click();
    await button(page, "Unknown").click();
    await page.getByRole("combobox", { name: "Sort plants" }).selectOption("nickname");
    await evidence(page, info, "garden-filter");
    await button(page, "Cancel").click();
    await expect(filter).toBeFocused();
    expect(params(page)).toEqual({ q: "Fern" });
    await filter.press("Enter");
    await button(page, "Room and safety").press("Enter");
    await expect(button(page, "Unknown")).toHaveAttribute("aria-pressed", "false");
    await button(page, /Window/).click();
    await button(page, "Unknown").click();
    await page.getByRole("combobox", { name: "Sort plants" }).selectOption("nickname");
    await button(page, "Apply filters").click();
    const combined = { q: "Fern", sort: "nickname", safety: "unknown", room };
    await expect.poll(() => params(page)).toEqual(combined);
    await expect(card(2)).toHaveCount(1);
    await expect(card(2)).toBeVisible();
    await expect(card(1)).toHaveCount(0);
    await expect(
      page.getByRole("status", { name: "Garden results" }).getByText("1 of 4 plants"),
    ).toBeVisible();
    await link("Archive").click();
    await expect.poll(() => params(page)).toEqual({ ...combined, archived: "1" });
    await expect(card(3)).toHaveCount(1);
    await expect(card(3)).toBeVisible();
    await link("List").click();
    await expect(page).toHaveURL(/\/plants\/list\?/);
    expect(params(page)).toEqual({ ...combined, archived: "1" });
    await expect(card(3)).toHaveCount(1);
    await expect(card(3)).toBeVisible();
    await expect(card(1)).toHaveCount(0);
    await link("Grid").click();
    await expect(page).toHaveURL(/\/plants\?/);
    await link("Active").click();
    await link("Rooms").click();
    await expect(page).toHaveURL(/\/plants\/rooms\?/);
    expect(params(page)).toEqual(combined);
    await expect(card(2)).toHaveCount(1);
    await expect(card(2)).toBeVisible();
    await expect(card(4)).toHaveCount(0);
    await expect(link("Manage rooms")).toHaveAttribute("href", "/settings/rooms");
    await link("Grid").click();
    await expect(page).toHaveURL(/\/plants\?/);
    await search.fill("Missing");
    await search.press("Enter");
    await expect(page.getByText("No matches", { exact: true })).toBeVisible();
    await search.press("Escape");
    await expect.poll(() => params(page)).toEqual({ sort: "nickname", safety: "unknown", room });
    await expect(search).toBeFocused();
    await search.fill("Ghost");
    await search.press("Enter");
    await expect(link("Reset all filters")).toBeVisible();
    await link("Reset all filters").click();
    await expect(page).toHaveURL("/plants");
    await expect(search).toHaveValue("");
    await page.goBack();
    await expect(search).toHaveValue("Ghost");
    expect(params(page)).toEqual({ ...combined, q: "Ghost" });
    await button(page, "Clear search").click();
    await expect(search).toBeFocused();
    await expect(card(2)).toHaveCount(1);
    await expect(card(2)).toBeVisible();
  } finally {
    await fixture.dispose();
  }
});

test("Garden refuses a stale search response, uses literal queries and shows the pet warning with its source", async ({
  page,
}, info) => {
  const fixture = await garden(page);
  const { ids } = fixture;
  const search = page.getByRole("searchbox", { name: "Search your garden" });
  const card = page.locator('main a[href="/plants/' + ids[1] + '"]');
  try {
    await page.goto("/plants");
    await expect(card).toHaveCount(1);
    await expect(card).toBeVisible();
    const hold = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    await page.route(
      (url) => url.pathname === "/plants" && url.searchParams.get("q") === "Fern",
      async (route) => {
        const response = await route.fetch();
        started.resolve();
        await hold.promise;
        await route.fulfill({ response }).catch(() => {});
      },
      { times: 1 },
    );
    await search.fill("Fern");
    await search.press("Enter");
    await started.promise;
    await search.fill("Fern Jade");
    hold.resolve();
    await expect.poll(() => params(page)).toEqual({ q: "Fern Jade" });
    await expect(search).toHaveValue("Fern Jade");
    await search.fill("%");
    await search.press("Enter");
    await expect(page.getByText("No matches", { exact: true })).toBeVisible();
    await page.goto("/plants?safety=toxic");
    await expect(card).toHaveCount(1);
    await expect(card).toBeVisible();
    await expect(card.getByLabel("Toxic to pets")).toBeVisible();
    await expect(
      page.getByRole("status", { name: "Garden results" }).getByText("2 of 4 plants"),
    ).toBeVisible();
    await card.press("Enter");
    await page.getByRole("tab", { name: "Info" }).click();
    const infoTab = page.getByRole("tabpanel", { name: "Info" });
    await expect(infoTab.getByText("Toxic to pets", { exact: true })).toBeVisible();
    await expect(infoTab.getByText("Safe for humans but toxic to cats")).toBeVisible();
    await evidence(page, info, "info-safety");
  } finally {
    await fixture.dispose();
  }
});

test("Garden sorts deterministically and retains unassigned plants and long species names", async ({
  page,
}) => {
  const fixture = await garden(page);
  const { ids } = fixture;
  try {
    for (const [sort, order] of Object.entries({
      lastUpdated: [0, 1, 2, 4],
      recent: [4, 2, 1, 0],
      oldest: [0, 1, 2, 4],
      nickname: [1, 4, 2, 0],
      health: [4, 1, 2, 0],
    })) {
      await page.goto("/plants?sort=" + sort);
      const links = page
        .locator("main a")
        .filter({ has: page.locator('[role="img"][aria-label^="Estimated"]') });
      await expect(links).toHaveCount(4);
      const targets = await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
      expect(targets).toEqual(order.map((i) => "/plants/" + ids[i]));
    }
    await page.goto("/plants?room=unassigned");
    await expect(
      page.getByRole("status", { name: "Garden results" }).getByText("1 of 4 plants"),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Thyme/ })).toBeVisible();
    await page.goto("/plants?safety=safe");
    await expect(
      page.getByRole("status", { name: "Garden results" }).getByText("1 of 4 plants"),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Fern Mint/ })).toBeVisible();
    await page.goto("/plants?q=Longifolia");
    await expect(
      page.getByRole("status", { name: "Garden results" }).getByText("1 of 4 plants"),
    ).toBeVisible();
    await page.getByRole("link", { name: /Fern Willow/ }).click();
    await page.getByRole("tab", { name: "Info" }).click();
    await expect(page.getByRole("tabpanel", { name: "Info" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await fixture.dispose();
  }
});

test("wishlist works without AI through failed saves, duplicates, keyboard Undo and one promotion", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  const { db, owner } = fixture;
  const path = "/plants/wishlist";
  const field = page.getByRole("textbox", { name: "Plant name to add to wishlist" });
  const entry = "Future fern";
  const wishlist = async () =>
    (await db.query("SELECT canonical_name,common_name FROM wishlist WHERE user_id=$1", [owner])).rows;
  const plants = async () =>
    (await db.query("SELECT id FROM plants WHERE nickname=$1 AND user_id=$2", [entry, owner])).rows;
  const failPost = () => interruptAction(page, path);
  try {
    await page.goto(path);
    await expect(button(page, "Suggest")).toHaveCount(0);
    const newWish = button(page, "New wish");
    await newWish.press("Enter");
    await expect(field).toBeFocused();
    await field.fill(entry);
    await failPost();
    await field.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: /retry/i })).toBeVisible();
    await expect(field).toHaveValue(entry);
    expect(await wishlist()).toEqual([]);
    await page
      .getByRole("dialog", { name: "Add to wishlist" })
      .getByRole("button", { name: "Add to wishlist" })
      .click();
    await expect(newWish).toBeFocused();
    await newWish.click();
    await expect(field).toHaveValue("");
    expect(await wishlist()).toEqual([{ canonical_name: entry, common_name: null }]);
    await field.fill("future FERN");
    await field.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "already" })).toBeVisible();
    await expect(field).toHaveValue("future FERN");
    await field.clear();
    await button(page, "Cancel").click();
    await expect(newWish).toBeFocused();
    const remove = button(page, "Remove " + entry + " from wishlist");
    const promote = button(page, "Add " + entry + " to garden");
    await remove.press("Enter");
    await expect(remove).toHaveCount(0);
    expect(await wishlist()).toEqual([]);
    await page.keyboard.press("F8");
    const undo = button(page, "Undo");
    await undo.press("Enter");
    await expect(promote).toBeVisible();
    expect(await wishlist()).toHaveLength(1);
    await promote.click();
    const dialog = page.getByRole("dialog", { name: "Add a plant" });
    const plantName = dialog.getByRole("textbox", { name: "Plant name" });
    await expect(plantName).toHaveValue(entry);
    await page.keyboard.press("Escape");
    await expect(promote).toBeFocused();
    expect(await wishlist()).toHaveLength(1);
    expect(await plants()).toHaveLength(0);
    await promote.click();
    const save = dialog.getByRole("button", { name: "Add plant", exact: true });
    await expect(plantName).toHaveValue(entry);
    await failPost();
    await save.click();
    await expect(dialog.getByRole("alert").filter({ hasText: /retry/i })).toBeVisible();
    await expect(save).toBeEnabled();
    await evidence(page, info, "wishlist-retry");
    expect(await wishlist()).toHaveLength(1);
    expect(await plants()).toHaveLength(0);
    await save.dblclick();
    await expect(page.getByRole("heading", { name: entry, exact: true })).toBeVisible();
    expect(await wishlist()).toHaveLength(0);
    expect(await plants()).toHaveLength(1);
  } finally {
    fixture.ids.push(...(await plants()).map((p) => p.id));
    await db.query("DELETE FROM wishlist WHERE user_id=$1 AND canonical_name=$2", [owner, entry]);
    await fixture.dispose();
  }
});

test("wishlist distinguishes no recommendations, connection failure, retry and adding a suggestion", async ({
  page,
}) => {
  const fixture = await fixtureGarden(page, { count: 0, ai: true });
  const { db, owner } = fixture;
  const path = "/plants/wishlist";
  const recommend = button(page, "Suggest");
  const model = async (value: string) =>
    db.query("UPDATE provider_credentials SET default_model=$1 WHERE user_id=$2 AND label='Fixture'", [
      value,
      owner,
    ]);
  try {
    await page.goto(path);
    await recommend.click();
    await expect(page.getByRole("status").filter({ hasText: "No more suggestions" })).toBeVisible();
    await interruptAction(page, path);
    await recommend.click();
    await expect(page.getByRole("alert").filter({ hasText: /retry/i })).toBeVisible();
    await model("fixture-recommend");
    await recommend.click();
    const add = button(page, "Add Aspidistra to wishlist");
    await expect(add).toBeVisible();
    await interruptAction(page, path);
    await add.click();
    await expect(page.getByRole("alert").filter({ hasText: /retry/i })).toBeVisible();
    await expect(add).toBeEnabled();
    await add.click();
    await expect(button(page, "Add Aspidistra elatior to garden")).toBeVisible();
    await expect(add).toHaveCount(0);
  } finally {
    await db.query("DELETE FROM wishlist WHERE user_id=$1 AND canonical_name='Aspidistra elatior'", [owner]);
    await fixture.dispose();
  }
});

test("a hundred garden cards retain the filtered scroll position across a plant and a broken cover", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  const { owner, ids, db } = fixture;
  const match = "Seedling";
  try {
    // One SQL round-trip also keeps creation dates identical, exercising the
    // stable tie-breaker without warming a hundred care schedules.
    const result = await db.query(
      `
      INSERT INTO plants(id,user_id,nickname,hero_photo_id)
      SELECT gen_random_uuid(),$1,$2::text||' '||lpad(n::text,3,'0'),
        CASE WHEN n=87 THEN gen_random_uuid()::text END
      FROM generate_series(1,100) AS seq(n) RETURNING id,nickname`,
      [owner, match],
    );
    ids.push(...result.rows.map((row) => row.id));
    const chosen = result.rows.find((row) => row.nickname === match + " 087");
    const url = "/plants?q=Seedling&sort=nickname";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    const heading = page.getByRole("status", { name: "Garden results" });
    await expect(heading).toHaveText("100 of 100 plants");
    const cards = page.locator("main a.plantcard");
    await expect(cards).toHaveCount(100);
    const target = page.getByRole("link", { name: /Seedling 087/ });
    await target.evaluate((link) => link.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(target.locator('[aria-label$="photo unavailable"]')).toHaveCount(1);
    await expect(target).toBeInViewport({ ratio: 1 });
    await target.focus();
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(2000);
    await evidence(page, info, "garden-dense");
    await target.press("Enter");
    await expect(page).toHaveURL("/plants/" + chosen.id);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(match + " 087");
    await expect(button(page, "Retry photo")).toBeVisible();
    await button(page, "Retry photo").tap();
    await expect(button(page, "Retry photo")).toBeEnabled();
    await page.getByRole("tab", { name: "Info", exact: true }).click();
    await expect(page).toHaveURL(/tab=info/);
    await page.getByRole("link", { name: "Back to Garden" }).click();
    await expect(page).toHaveURL(url);
    await expect(cards).toHaveCount(100);
    await expect(target).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(4);
    await expect(target).toBeFocused();
    await expect(page.getByRole("searchbox", { name: "Search your garden" })).toHaveValue(match);
    // Returning with the browser and a pointer must find the same card too.
    await target.tap();
    await expect(page).toHaveURL("/plants/" + chosen.id);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(match + " 087");
    const tab = (name: string) => page.getByRole("tab", { name, exact: true });
    await expect(tab("Overview")).toHaveAttribute("aria-selected", "true");
    await tab("Timeline").tap();
    await expect(page).toHaveURL(/tab=timeline/);
    await tab("Care").tap();
    await expect(page).toHaveURL(/tab=care/);
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(4);
    await page.goForward();
    await expect(page).toHaveURL("/plants/" + chosen.id + "?tab=care");
    await expect(tab("Care")).toHaveAttribute("aria-selected", "true");
    await tab("Care").press("ArrowRight");
    await expect(tab("Photos")).toBeFocused();
    await expect(page).toHaveURL(/tab=photos/);
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(target).toBeFocused();
  } finally {
    await fixture.dispose();
  }
});

test("Back to Garden rechecks the history entry after the detail route mounts", async ({ page }) => {
  const fixture = await fixtureGarden(page, { name: "Jasmine" });
  const url = "/plants?q=Jasmine&sort=nickname";
  try {
    await page.goto(url);
    const card = page.getByRole("link", { name: /Jasmine 1/ });
    await expect(card).toBeVisible();
    // Simulate the client route rendering before the browser publishes
    // its new history entry. Keep the real navigation and history stack.
    await page.evaluate(() => {
      const nav = (window as Window & { navigation?: EventTarget }).navigation;
      if (!nav) throw Error("This test requires the browser navigation history API.");
      Object.defineProperty(nav, "entries", { value: () => [], configurable: true });
    });
    await card.press("Enter");
    const back = page.getByRole("link", { name: "Back to Garden" });
    await expect(back).toBeVisible();
    await page.evaluate(() => {
      const nav = (window as Window & { navigation?: EventTarget }).navigation;
      if (!nav) throw Error("This test requires the browser navigation history API.");
      Reflect.deleteProperty(nav, "entries");
    });
    await page.getByRole("tab", { name: "Info", exact: true }).click();
    await expect(page).toHaveURL(/tab=info/);
    await expect(back).toHaveAttribute("href", url);
    await back.press("Enter");
    await expect(page).toHaveURL(url);
    await expect(card).toBeFocused();
  } finally {
    await fixture.dispose();
  }
});

test("Care shortcuts replace the plant view and preserve the previous page", async ({ page }) => {
  const fixture = await fixtureGarden(page, { name: "Basil" });
  const url = "/plants?q=Basil";
  const card = page.getByRole("link", { name: /Basil 1/ });
  const care = page.getByRole("tab", { name: "Care", exact: true });
  try {
    await page.goto(url);
    for (const viaMenu of [false, true]) {
      await card.click();
      if (viaMenu) {
        await button(page, "More actions for water on Basil 1").click();
        await page.getByRole("link", { name: "Edit task" }).click();
      } else {
        await page.locator('a.plantref[href*="?tab=care#schedule-"]').press("Enter");
      }
      await expect(page).toHaveURL(/tab=care#schedule-/);
      await expect(care).toHaveAttribute("aria-selected", "true");
      await page.goBack();
      await expect(page).toHaveURL(url);
      await expect(card).toBeFocused();
    }
    await page.goto("/");
    await button(page, "More actions for water on Basil 1").click();
    await page.getByRole("link", { name: "Edit task" }).click();
    await expect(care).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await expect(page).toHaveURL("/");
  } finally {
    await fixture.dispose();
  }
});
