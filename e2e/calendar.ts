import { expect, test } from "@playwright/test";
import { evidence, fixtureGarden } from "./garden";

test.describe("calendar dates", () => {
  test.use({ timezoneId: "America/Los_Angeles", viewport: { width: 320, height: 750 } });
  test("clamp, obey week start, keep focus and handle rapid keys", async ({ page }, info) => {
    const { db, dispose, owner, ids } = await fixtureGarden(page, { name: "Camellia" });
    const {
      rows: [{ week_start: start }],
    } = await db.query("SELECT week_start FROM settings WHERE user_id=$1", [owner]);
    const day = (pattern: RegExp) => page.getByRole("button", { name: pattern });
    try {
      await db.query("UPDATE settings SET week_start=0 WHERE user_id=$1", [owner]);
      await db.query("UPDATE schedules SET next_due_at=$1 WHERE plant_id=$2", [
        Date.parse("2024-02-29T00:10Z"),
        ids[0],
      ]);
      await page.goto("/calendar?m=2024-02&d=2024-01-31");
      await expect(page).toHaveURL(/m=2024-02&d=2024-02-29$/);
      const leap = day(/Thursday, February 29, 2024/);
      await expect(leap).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("heading", { name: "Thursday, February 29" })).toBeVisible();
      await expect(page.getByRole("link", { name: /Camellia/ })).toBeVisible();
      await evidence(page, info, "calendar-overdue-320");
      await leap.focus();
      await leap.press("Home");
      await expect(day(/Sunday, February 25,/)).toBeFocused();
      await page.keyboard.press("End");
      await expect(day(/Saturday, March 2,/)).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(day(/Saturday, March 9,/)).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await expect(day(/Monday, March 11,/)).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(day(/Monday, March 4,/)).toBeFocused();
      await page.keyboard.press("PageUp");
      await expect(day(/Sunday, February 4,/)).toBeFocused();
      await page.keyboard.press("PageDown");
      await expect(day(/Monday, March 4,/)).toBeFocused();
      await day(/Wednesday, March 6,/).tap();
      await expect(page).toHaveURL(/m=2024-03&d=2024-03-06/);
      await page.goBack();
      await expect(day(/Monday, March 4,/)).toHaveAttribute("aria-pressed", "true");
      await page.goForward();
      await expect(day(/Wednesday, March 6,/)).toHaveAttribute("aria-pressed", "true");
      await day(/Previous month/).click();
      await expect(page.getByRole("heading", { name: "Tuesday, February 6" })).toBeVisible();
      await db.query("UPDATE settings SET week_start=1 WHERE user_id=$1", [owner]);
      await page.goto("/calendar?m=2023-12&d=2023-12-31");
      await day(/Next month/).click();
      await expect(day(/Wednesday, January 31,/)).toHaveAttribute("aria-pressed", "true");
      await day(/Wednesday, January 31,/).press("Home");
      await expect(day(/Monday, January 29,/)).toBeFocused();
      await day(/Tuesday, January 30,/).press("Space");
      await expect(day(/Tuesday, January 30,/)).toHaveAttribute("aria-pressed", "true");
      await day(/Wednesday, January 31,/).press("Enter");
      await expect(day(/Wednesday, January 31,/)).toHaveAttribute("aria-pressed", "true");
      await day(/Next month/).click();
      await expect(leap).toHaveAccessibleName(/1 task, overdue/);
      await expect(leap).toHaveText(/29.*!.*1/);
      const grid = page.getByRole("grid", { name: "Choose a date" });
      await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1);
      const bounds = await grid.getByRole("button").evaluateAll((buttons) =>
        buttons.map((b) => {
          const { width, height, x, y } = b.getBoundingClientRect();
          return (
            width >= 24 &&
            height >= 44 &&
            b.contains(document.elementFromPoint(x + width / 2, y + height / 2))
          );
        }),
      );
      expect(bounds.every(Boolean)).toBe(true);
      const today = new Date().toISOString().slice(0, 10);
      await page.getByRole("button", { name: "Today", exact: true }).click();
      await expect(page).toHaveURL(new RegExp("d=" + today + "$"));
      await expect(grid.locator('[aria-current="date"]')).toHaveAttribute("aria-pressed", "true");
      await page.goto("/calendar?m=2025-13&d=2025-02-29");
      await expect(page).toHaveURL(new RegExp("d=" + today + "$"));
    } finally {
      await db.query("UPDATE settings SET week_start=$1 WHERE user_id=$2", [start, owner]);
      await dispose();
    }
  });
});

test("Today distinguishes empty, unscheduled, future, outdoor and due work", async ({ page }, info) => {
  const { db, dispose, owner, ids } = await fixtureGarden(page, { name: "Olive" });
  const {
    rows: [prefs],
  } = await db.query("SELECT home_lat,home_lon FROM settings WHERE user_id=$1", [owner]);
  const today = () => page.goto("/");
  try {
    await db.query("UPDATE plants SET archived_at=1 WHERE id=$1", [ids[0]]);
    await today();
    await expect(page.getByRole("link", { name: "Add your first plant" })).toHaveAttribute(
      "href",
      "/plants/new",
    );
    await db.query("UPDATE plants SET archived_at=NULL WHERE id=$1", [ids[0]]);
    await db.query("UPDATE schedules SET enabled=false WHERE plant_id=$1", [ids[0]]);
    await today();
    await expect(page.getByRole("link", { name: "Set a schedule" })).toHaveAttribute(
      "href",
      "/plants/" + ids[0] + "?tab=care",
    );
    await db.query("UPDATE schedules SET enabled=true,next_due_at=$1 WHERE plant_id=$2", [
      Date.now() + 9 * 86400000,
      ids[0],
    ]);
    await today();
    await expect(page.getByRole("heading", { name: "Nothing due today" })).toBeVisible();
    await expect(page.getByRole("main").getByText(/next seven days/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Visit your garden" })).toHaveAttribute("href", "/plants");
    await page.setViewportSize({ width: 1440, height: 900 });
    await db.query("UPDATE schedules SET next_due_at=$1 WHERE plant_id=$2", [
      Date.now() + 2 * 86400000,
      ids[0],
    ]);
    await today();
    const upcoming = page.getByRole("heading", { name: "Upcoming" });
    await expect(upcoming).toBeVisible();
    await expect(
      page.getByRole("complementary", { name: "Upcoming care" }).getByRole("link", { name: /Olive/ }),
    ).toBeVisible();
    expect((await upcoming.boundingBox())!.x).toBeLessThan(720);
    await expect(page.getByRole("main")).toContainText("in 2 days");
    await evidence(page, info, "today-upcoming-desktop");
    const week = page.getByRole("group", { name: "Next seven days" });
    await week.getByRole("button").first().click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Open day in Calendar" })).toBeVisible();
    await week.getByRole("button").nth(2).click();
    await page.getByRole("button", { name: "Show all" }).click();
    await expect(week.getByRole("button").nth(2)).toBeFocused();
    const end = new Date();
    end.setUTCHours(23, 59, 59, 999);
    await db.query("UPDATE schedules SET next_due_at=$1 WHERE plant_id=$2", [end.getTime(), ids[0]]);
    await db.query("UPDATE settings SET home_lat=1,home_lon=2 WHERE user_id=$1", [owner]);
    await db.query("UPDATE plants SET placement='outdoor' WHERE id=$1", [ids[0]]);
    await page.setViewportSize({ width: 320, height: 760 });
    await today();
    await expect(page.getByText("Nothing due today")).toHaveCount(0);
    const due = page.getByRole("list", { name: "Due today" });
    await expect(page.getByRole("heading", { name: "Today’s care" })).toBeVisible();
    await expect(due.getByRole("listitem")).toHaveCount(1);
    await expect(due.getByRole("button", { name: "Mark water done for Olive 1", exact: true })).toBeVisible();
    const progress = page.getByRole("progressbar", { name: "Today’s care progress" });
    await expect(progress).toHaveCount(1);
    await expect(progress).toBeVisible();
    await expect(progress).toHaveText("0 of 1 done");
    await expect(progress).toHaveAttribute("aria-valuenow", "0");
    await expect(progress).toHaveAttribute("aria-valuemax", "1");
    await expect(page.getByRole("main").getByText(/Frost.*-3°C/)).toBeVisible();
    await expect(page.getByRole("main").getByText(/Rain.*7 mm/)).toBeVisible();
    await evidence(page, info, "today-weather-320");
    await db.query("UPDATE plants SET placement='indoor' WHERE id=$1", [ids[0]]);
    await today();
    await expect(page.getByRole("main").getByText(/Frost|Rain/)).toHaveCount(0);
    const start = new Date().setUTCHours(0, 0, 0, 0);
    await db.query("UPDATE schedules SET next_due_at=$1 WHERE plant_id=$2", [start, ids[0]]);
    await page.goto("/plants");
    await expect(page.getByRole("link", { name: /Olive/ })).toContainText("Water today");
    await db.query("UPDATE schedules SET next_due_at=$1 WHERE plant_id=$2", [start - 1, ids[0]]);
    await today();
    await expect(due.getByRole("listitem")).toHaveCount(1);
    await expect(
      due.getByRole("link", { name: /Olive/ }).getByText("1 day overdue", { exact: true }),
    ).toBeVisible();
  } finally {
    await db.query("UPDATE settings SET home_lat=$1,home_lon=$2 WHERE user_id=$3", [
      prefs.home_lat,
      prefs.home_lon,
      owner,
    ]);
    await dispose();
  }
});

test("Calendar planner protects drafts and keeps one-off dates separate from repeats", async ({
  page,
}, info) => {
  const { ids, db, dispose } = await fixtureGarden(page, { name: "Juniper" });
  const id = ids[0];
  const target = "/calendar?m=2028-02&d=2028-02-29";
  const newTask = page.getByRole("button", { name: "Add task", exact: true });
  const planner = page.getByRole("dialog", { name: "Add task" });
  const submit = planner.getByRole("button", { name: "Add task", exact: true });
  const custom = planner.getByRole("textbox", { name: "Task name" });
  const records = async () => (await db.query("SELECT title,due_at FROM tasks WHERE plant_id=$1", [id])).rows;
  try {
    await page.goto(target);
    await newTask.press("Enter");
    await expect(planner.getByLabel("Next date")).toHaveValue("2028-02-29");
    await expect(planner.getByRole("combobox", { name: "Plant" })).toHaveCount(0);
    await expect(planner.getByText("Juniper 1", { exact: true })).toBeVisible();
    await planner.getByLabel("Care").selectOption("custom");
    await custom.fill("Check lower leaves");
    await evidence(page, info, "calendar-plan");
    await page.keyboard.press("Escape");
    const discard = page.getByRole("dialog", { name: "Discard this task?" });
    await expect(discard.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(custom).toHaveValue("Check lower leaves");
    expect(await records()).toHaveLength(0);
    await custom.press("Enter");
    await expect(planner).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Open tasks" })).toContainText("Check lower leaves");
    expect(await records()).toEqual([
      { title: "Check lower leaves", due_at: String(Date.parse("2028-02-29T12:00Z")) },
    ]);
    await newTask.click();
    await expect(planner.getByRole("combobox", { name: "Plant" })).toHaveCount(0);
    await expect(planner.getByText("Juniper 1", { exact: true })).toBeVisible();
    await planner.getByRole("checkbox", { name: "Repeat this task" }).check();
    await submit.click();
    await expect(planner.getByRole("alert")).toContainText("already has a schedule");
    await expect(planner.getByLabel("Next date")).toHaveValue("2028-02-29");
    await planner.getByLabel("Care").selectOption("rotate");
    await planner.getByRole("spinbutton").fill("10");
    await submit.click();
    await expect(planner).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("list", { name: "Open tasks" }).getByRole("listitem")).toHaveCount(2);
    expect(await records()).toHaveLength(1);
    expect(
      (
        await db.query(
          "SELECT interval_days,next_due_at FROM schedules WHERE plant_id=$1 AND task_type='rotate'",
          [id],
        )
      ).rows,
    ).toEqual([{ interval_days: 10, next_due_at: String(Date.parse("2028-02-29T12:00Z")) }]);
    expect((await db.query("SELECT id FROM care_log WHERE plant_id=$1", [id])).rowCount).toBe(0);
    await page
      .getByRole("list", { name: "Open tasks" })
      .getByRole("link", { name: /Juniper/ })
      .first()
      .click();
    await page.getByRole("tab", { name: "Info" }).press("Enter");
    const back = page.getByRole("link", { name: "Back to Calendar" });
    await expect(back).toHaveAttribute("href", target);
    await back.press("Enter");
    await expect(page).toHaveURL(target);
    await expect(page.getByRole("button", { name: /February 29, 2028/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  } finally {
    await dispose();
  }
});
