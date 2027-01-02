import { test, expect } from "@playwright/test";
import { fixtureGarden, interruptAction } from "./garden";

test("finder opens from the shell on mobile and desktop, supports both shortcuts and restores focus", async ({
  page,
}) => {
  const fixture = await fixtureGarden(page, { name: "Fern" });
  try {
    const trigger = page.getByRole("button", { name: "Search plants", exact: true });
    const dialog = page.getByRole("dialog", { name: "Find a plant" });
    const search = page.getByRole("searchbox", { name: "Search by plant or room" });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(trigger).toBeVisible();
    await trigger.focus();
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.focus();
    await page.keyboard.press("Meta+k");
    await expect(dialog).toBeVisible();
    await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(trigger).toBeVisible();
    await trigger.tap();
    await expect(dialog).toBeVisible();
    await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    expect(fixture.ids).toHaveLength(1);
  } finally {
    await fixture.dispose();
  }
});

test("finder filters persisted plants by name, room and species, excludes archived plants and navigates with Enter", async ({
  page,
}) => {
  const fixture = await fixtureGarden(page, { count: 3 });
  const roomId = (
    await fixture.db.query(
      "INSERT INTO rooms(id,user_id,name) VALUES(gen_random_uuid(),$1,'Reading nook') RETURNING id",
      [fixture.owner],
    )
  ).rows[0].id as string;
  const speciesIds: string[] = [];
  try {
    const species = [
      ["Hoya carnosa", "Wax plant"],
      ["Monstera deliciosa", "Swiss cheese plant"],
      ["Fern species", "Archived fern"],
    ];
    for (const [index, [canonical, common]] of species.entries()) {
      const row = (
        await fixture.db.query(
          "INSERT INTO species(id,canonical_name,common_name) VALUES(gen_random_uuid(),$1,$2) RETURNING id",
          [canonical, common],
        )
      ).rows[0];
      speciesIds.push(row.id as string);
      await fixture.db.query(
        "UPDATE plants SET nickname=$1,species_id=$2,room_id=$3,archived_at=$4 WHERE id=$5",
        [
          ["Silver pothos", "Golden pothos", "Archived pothos"][index],
          row.id,
          index === 0 ? roomId : null,
          index === 2 ? Date.now() : null,
          fixture.ids[index],
        ],
      );
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "Search plants", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Find a plant" });
    const search = page.getByRole("searchbox", { name: "Search by plant or room" });
    const results = dialog.getByRole("link");
    await expect(results).toHaveCount(2);

    await search.fill("missing");
    await dialog.getByRole("button", { name: "Clear search" }).tap();
    await expect(search).toBeFocused();
    await expect(results).toHaveCount(2);
    await search.press("ArrowDown");
    await expect(results.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(results.last()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(results.first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(search).toBeFocused();
    await search.fill("silver");
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText("Silver pothos");

    await search.fill("reading nook");
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText("Silver pothos");

    await search.fill("hoya");
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText("Silver pothos");

    await search.fill("wax plant");
    await expect(results).toHaveCount(1);
    await search.evaluate((input) => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }));
    });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await search.press("Enter");
    await expect(page).toHaveURL(new RegExp("/plants/" + fixture.ids[0] + "$"));
    await expect(page.getByRole("heading", { name: "Silver pothos" })).toBeVisible();
    await page.keyboard.press("Control+k");
    await expect(results).toHaveCount(2);
    const href = await results.last().getAttribute("href");
    await search.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(href!);
  } finally {
    await fixture.db.query("DELETE FROM species WHERE id=ANY($1)", [speciesIds]);
    await fixture.db.query("DELETE FROM rooms WHERE id=$1", [roomId]);
    await fixture.dispose();
  }
});

test("finder shows its empty state and recovers from a failed load with Retry search", async ({ page }) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const trigger = page.getByRole("button", { name: "Search plants", exact: true });
    await trigger.tap();
    const dialog = page.getByRole("dialog", { name: "Find a plant" });
    await expect(dialog.getByRole("heading", { name: "Your garden is empty" })).toBeVisible();
    await page.keyboard.press("Escape");

    await interruptAction(page, "/");
    await trigger.tap();
    await expect(dialog.getByRole("alert")).toContainText("Couldn’t load your garden");
    await expect(dialog.getByRole("searchbox", { name: "Search by plant or room" })).toBeFocused();
    await dialog.getByRole("button", { name: "Retry search" }).click();
    await expect(dialog.getByRole("heading", { name: "Your garden is empty" })).toBeVisible();
    // Radix hides the header from assistive technology while the finder
    // is open. Observe the real trigger for an unintended focus return.
    await page
      .getByRole("button", { name: "Search plants", exact: true, includeHidden: true })
      .evaluate((opener) => {
        opener.addEventListener("focus", () => opener.setAttribute("data-stolen-focus", "true"), {
          once: true,
        });
      });
    await dialog.getByRole("link", { name: "Add plant" }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Add a plant" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Add plant", exact: true })).toBeFocused();
    await expect(trigger).not.toHaveAttribute("data-stolen-focus", "true");
  } finally {
    await fixture.dispose();
  }
});
