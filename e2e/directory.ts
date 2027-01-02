import { test, expect } from "@playwright/test";
import { interruptAction, fixtureGarden, evidence } from "./garden";

test("Settings shortcuts save only confirmed choices, undo failed changes and keep room links current", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 1 });
  const { db, owner, ids } = fixture;
  const settings = async () =>
    (
      await db.query(
        'SELECT name,theme_mode,week_start,ai_enabled FROM "user" u JOIN settings s ON s.user_id=u.id WHERE u.id=$1',
        [owner],
      )
    ).rows[0];
  const original = await settings();
  const fail = () => interruptAction(page, "/settings");
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "light" });
    await db.query("UPDATE settings SET theme_mode='system',week_start=0 WHERE user_id=$1", [owner]);
    await page.goto("/settings");
    await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    const edit = page.getByRole("button", { name: "Edit display name" });
    await edit.press("Enter");
    const name = page.getByRole("textbox", { name: "Display name" });
    await expect(name).toBeFocused();
    await name.fill("Garden visitor");
    await page.keyboard.press("Escape");
    await expect(edit).toBeFocused();
    expect((await settings()).name).toBe(original.name);
    await edit.press("Enter");
    await name.fill("Pat Green");
    await fail();
    await name.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: /retry/i })).toBeVisible();
    await expect(name).toHaveValue("Pat Green");
    expect((await settings()).name).toBe(original.name);
    await name.press("Enter");
    await expect(edit).toBeFocused();
    await expect(page.getByText("Pat", { exact: true })).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pat");
    await page.goto("/settings");
    const dark = page.getByRole("switch", { name: "Dark mode" });
    await fail();
    await dark.press("Space");
    await expect(page.getByRole("button", { name: "Retry save" })).toBeVisible();
    await expect(dark).not.toBeChecked();
    await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
    expect((await settings()).theme_mode).toBe("system");
    await page.getByRole("button", { name: "Retry save" }).click();
    await expect(dark).toBeChecked();
    await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
    await page.getByRole("main").getByText("Start week on Monday", { exact: true }).tap();
    await expect(page.getByRole("switch", { name: "Start week on Monday" })).toBeChecked();
    await page.getByRole("switch", { name: "AI tools" }).click();
    await expect
      .poll(settings)
      .toEqual({ name: "Pat Green", week_start: 1, theme_mode: "dark", ai_enabled: true });
    await expect(page.getByText("Settings saved")).toBeVisible();
    await page.reload();
    await expect(dark).toBeChecked();
    await expect(page.getByRole("link", { name: /No provider configured/ })).toBeVisible();
    const manage = page.getByRole("button", { name: "Manage rooms", exact: true });
    await manage.tap();
    const rooms = page.getByRole("dialog", { name: "Rooms", exact: true });
    const room = rooms.getByRole("textbox", { name: "New room" });
    await expect(room).toBeFocused();
    await room.fill("Window seat");
    await room.press("Enter");
    const remove = rooms.getByRole("button", { name: "Remove room Window seat" });
    await expect(remove).toBeVisible();
    await room.fill("window SEAT");
    await room.press("Enter");
    await expect(rooms.getByRole("alert")).toContainText("already");
    await evidence(page, info, "room-sheet-dark");
    await room.clear();
    await db.query(
      "UPDATE plants SET room_id=(SELECT id FROM rooms WHERE user_id=$1 AND name='Window seat') WHERE id=$2",
      [owner, ids[0]],
    );
    await page.reload();
    await manage.click();
    await remove.click();
    await expect(page.getByText(/1 linked plant to Unassigned/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(remove).toBeFocused();
    await remove.press("Enter");
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(rooms.getByRole("status")).toHaveText("Window seat removed.");
    await expect(remove).toHaveCount(0);
    await expect(room).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(manage).toBeFocused();
    expect((await db.query("SELECT room_id FROM plants WHERE id=$1", [ids[0]])).rows[0].room_id).toBeNull();
    await page.getByRole("link", { name: /Archived plants/ }).click();
    await expect(page).toHaveURL(/plants\?archived=1/);
  } finally {
    await db.query('UPDATE "user" SET name=$1 WHERE id=$2', [original.name, owner]);
    await db.query("UPDATE settings SET theme_mode=$1,week_start=$2 WHERE user_id=$3", [
      original.theme_mode,
      original.week_start,
      owner,
    ]);
    await db.query("DELETE FROM rooms WHERE user_id=$1 AND name='Window seat'", [owner]);
    await fixture.dispose();
  }
});
