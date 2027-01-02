import { test, expect } from "@playwright/test";
import { interruptAction, fixtureGarden, evidence, dropSaveResponse } from "./garden";

test.describe("one-off recovery", () => {
  test.use({ timezoneId: "Pacific/Kiritimati", viewport: { width: 320, height: 680 } });
  test("validates dates, preserves an interrupted draft and handles deletion by keyboard", async ({
    page,
  }, info) => {
    const fixture = await fixtureGarden(page, { name: "Thyme" });
    try {
      const url = "/plants/" + fixture.ids[0];
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const title = page.getByRole("textbox", { name: "Task title" });
      const due = page.getByRole("tabpanel", { name: "Overview" }).getByLabel("Due date", { exact: true });
      await page.goto(url);
      await expect(due).toHaveValue(new Date().toISOString().slice(0, 10));
      await title.fill("  ");
      await title.press("Enter");
      await expect(page.getByRole("alert").filter({ hasText: "Enter a task title." })).toBeVisible();
      await expect(title).toBeFocused();
      await title.fill("Check drainage");
      await due.fill("");
      await button("Add task").click();
      await expect(due).toBeFocused();
      await due.fill("2028-02-29");
      const q = () => fixture.db.query("SELECT title,due_at FROM tasks WHERE plant_id=$1", [fixture.ids[0]]);
      expect((await q()).rowCount).toBe(0);
      await interruptAction(page, "/plants/" + fixture.ids[0]);
      await title.press("Enter");
      await expect(page.getByRole("alert").filter({ hasText: "retry" })).toBeVisible();
      await expect(title).toHaveValue("Check drainage");
      await expect(due).toHaveValue("2028-02-29");
      expect((await q()).rowCount).toBe(0);
      await button("Add task").tap();
      await expect(button("Delete Check drainage")).toBeVisible();
      expect((await q()).rows).toEqual([
        { title: "Check drainage", due_at: String(Date.UTC(2028, 1, 29, 12)) },
      ]);
      await expect(title).toBeFocused();
      await expect
        .poll(() =>
          title.evaluate((el) => {
            const { top, bottom } = el.getBoundingClientRect();
            return (
              top >= document.querySelector("header")!.getBoundingClientRect().bottom &&
              bottom <= document.querySelector("[data-bottom-nav]")!.getBoundingClientRect().top
            );
          }),
        )
        .toBe(true);
      await evidence(page, info, "one-off");
      await page.goto("/calendar?m=2028-02&d=2028-02-29");
      const complete = button("Mark Check drainage done for Thyme 1");
      await expect(complete).toBeVisible();
      await complete.press("Enter");
      const early = page.getByRole("dialog", { name: "Log this early?" });
      await expect(early).toContainText("Feb 29, 2028");
      await expect(button("Cancel")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(complete).toBeFocused();
      const completion = async () =>
        (await fixture.db.query("SELECT completed_at FROM tasks WHERE plant_id=$1", [fixture.ids[0]])).rows[0]
          .completed_at;
      expect(await completion()).toBeNull();
      await complete.press("Enter");
      await button("Log today").press("Enter");
      await expect(early).toHaveCount(0);
      await expect(button("Undo")).toBeVisible();
      await expect(page.getByText("Completed Check drainage · Thyme 1", { exact: true })).toBeVisible();
      await expect(complete).toHaveCount(0);
      expect(await completion()).not.toBeNull();
      await button("Undo").press("Enter");
      await expect(complete).toBeVisible();
      expect(await completion()).toBeNull();
      await page.goto(url);
      const del = button("Delete Check drainage");
      await del.press("Enter");
      await expect(button("Cancel")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(del).toBeFocused();
      expect((await q()).rowCount).toBe(1);
      await del.press("Enter");
      await button("Delete task").press("Enter");
      await expect(page.getByText("Deleted Check drainage.", { exact: true })).toBeVisible();
      await expect(title).toBeFocused();
      await expect(del).toHaveCount(0);
      expect((await q()).rowCount).toBe(0);
      expect(
        (await fixture.db.query("SELECT * FROM care_log WHERE plant_id=$1", [fixture.ids[0]])).rowCount,
      ).toBe(0);
    } finally {
      await fixture.dispose();
    }
  });
});

test("care sheet supports Escape, failed snooze, retry, Undo and a stale toast", async ({ page }, info) => {
  const fixture = await fixtureGarden(page, { name: "Lime" });
  const btn = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
  const more = btn("More actions for water on Lime 1");
  const rows = () =>
    fixture.db.query("SELECT next_due_at,last_completed_at FROM schedules WHERE plant_id=$1", [
      fixture.ids[0],
    ]);
  try {
    await page.goto("/");
    const before = (await rows()).rows;
    await more.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(btn("Close")).toBeFocused();
    await expect(btn(/Skip.*soil still wet/)).toBeVisible();
    for (const count of [1, 3, 7]) await expect(btn(new RegExp("Snooze " + count + " day"))).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await more.tap();
    await interruptAction(page, "/");
    await btn(/Snooze 3 days/).tap();
    await expect(page.getByRole("alert").filter({ hasText: "retry" })).toBeVisible();
    expect((await rows()).rows).toEqual(before);
    await evidence(page, info, "care-sheet");
    await btn(/Snooze 3 days/).tap();
    // A modal hides the underlying controls from role queries. Check the
    // real row transition and wait for the acknowledged Undo before SQL.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(more).toHaveCount(0);
    const undo = btn("Undo");
    await undo.press("Enter");
    await expect(page.getByRole("listitem").filter({ hasText: "Care restored" })).toBeVisible();
    await expect(more).toBeVisible();
    await expect(more).toBeEnabled();
    expect((await rows()).rows).toEqual(before);
    await btn("Mark water done for Lime 1").tap();
    await expect(more).toHaveCount(0);
    await undo.focus();
    const changed = String(Date.now() + 14 * 86400000);
    await fixture.db.query("UPDATE schedules SET next_due_at=$1 WHERE plant_id=$2", [
      changed,
      fixture.ids[0],
    ]);
    await undo.press("Enter");
    await expect(page.getByText(/schedule changed|newer|since|changed since/i).first()).toBeVisible();
    expect((await rows()).rows[0].next_due_at).toBe(changed);
  } finally {
    await fixture.dispose();
  }
});

test("an interrupted Done retry returns one completion and an accessible Undo", async ({ page }) => {
  const fixture = await fixtureGarden(page, { name: "Rowan" });
  const id = fixture.ids[0];
  try {
    const done = page.getByRole("button", { name: "Mark water done for Rowan 1" });
    const log = async () =>
      (await fixture.db.query("SELECT id,occurred_at FROM care_log WHERE plant_id=$1", [id])).rows;
    const schedule = async () =>
      (await fixture.db.query("SELECT next_due_at,last_completed_at FROM schedules WHERE plant_id=$1", [id]))
        .rows;
    const prior = await schedule();
    await page.goto("/");
    await dropSaveResponse(page, "/");
    await done.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: /retry/i })).toBeVisible();
    const beforeRetry = await log();
    expect(beforeRetry).toHaveLength(1);
    await expect(done).toBeEnabled();
    await done.press("Enter");
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeVisible();
    expect(await log()).toEqual(beforeRetry);
    await undo.press("Enter");
    await expect(page.getByRole("listitem").filter({ hasText: "Care restored" })).toBeVisible();
    await expect(done).toBeVisible();
    await expect(done).toBeEnabled();
    expect(await schedule()).toEqual(prior);
    expect(await log()).toHaveLength(0);
  } finally {
    await fixture.dispose();
  }
});

for (const response of ["fast", "slow"]) {
  test(
    "a second touch on the removed Done target never completes its neighbor (" + response + " response)",
    async ({ page }) => {
      const fixture = await fixtureGarden(page, { name: "Basil", count: 3 });
      try {
        await page.goto("/");
        let delayed = false;
        if (response === "slow")
          await page.route("**/*", async (route) => {
            const request = route.request();
            if (!delayed && request.method() === "POST" && request.headers()["next-action"]) {
              delayed = true;
              // Make the server response outlast the physical double-tap window.
              await new Promise((resolve) => setTimeout(resolve, 650));
            }
            await route.fallback();
          });
        const button = page.getByRole("button", { name: "Mark water done for Basil 1" });
        await expect(button).toBeVisible();
        const hit = await button.boundingBox();
        if (!hit) throw Error("No hit target");
        const tap = () => page.touchscreen.tap(hit.x + hit.width / 2, hit.y + hit.height / 2);
        await tap();
        await expect(button).toHaveCount(0);
        if (response === "slow") expect(delayed).toBe(true);
        await tap();
        // A second tap aimed where the old button was must leave the next plant open.
        const second = page.getByRole("button", { name: "Mark water done for Basil 2" });
        await expect(second).toBeEnabled();
        expect(
          (await fixture.db.query("SELECT plant_id FROM care_log WHERE plant_id=ANY($1)", [fixture.ids]))
            .rows,
        ).toEqual([{ plant_id: fixture.ids[0] }]);
        await second.press("Enter");
        await expect(second).toHaveCount(0);
      } finally {
        await fixture.dispose();
      }
    },
  );
}

test("a touch that starts between rows cannot click the Done button that moves under it", async ({ page }) => {
  const f = await fixtureGarden(page, { name: "Mint", count: 3 });
  try {
    await page.goto("/");
    const done = (n: number) =>
      page.getByRole("button", { name: "Mark water done for Mint " + n, exact: true });
    await expect(done(1)).toBeVisible();
    const hit = await done(1).boundingBox();
    if (!hit) throw Error("No Done target");
    const spot = { x: Math.round(hit.x + hit.width / 2), y: Math.round(hit.y + hit.height / 2) };
    await page.touchscreen.tap(spot.x, spot.y);
    await page.waitForFunction(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest("button")?.ariaLabel === "Mark water done for Mint 2",
      spot,
    );
    // WebKit can deliver touch pointerdown to the list, then synthesize
    // a mouse click on the newly painted row at the very same coordinates.
    await done(2).evaluate((next, { x, y }) => {
      const list = next.closest("ul, ol");
      if (!list) throw Error("No task list");
      const point = { bubbles: true, cancelable: true, clientX: x, clientY: y };
      list.dispatchEvent(new PointerEvent("pointerdown", { ...point, pointerType: "touch" }));
      list.dispatchEvent(new PointerEvent("pointerup", { ...point, pointerType: "touch" }));
      next.dispatchEvent(new MouseEvent("click", { ...point, detail: 1 }));
    }, spot);
    await expect(done(2)).toBeEnabled();
    const logs = () =>
      f.db.query("SELECT plant_id FROM care_log WHERE plant_id=ANY($1)", [f.ids]).then((r) => r.rows);
    expect(await logs()).toEqual([{ plant_id: f.ids[0] }]);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(done(2)).toHaveCount(0);
    await expect(done(3)).toBeEnabled();
    expect(await logs()).toHaveLength(2);
  } finally {
    await f.dispose();
  }
});

test("a late second touch is consumed once at the vacated location", async ({ page }) => {
  const f = await fixtureGarden(page, { name: "Thyme", count: 3 });
  try {
    await page.goto("/");
    const done = (n: number) =>
      page.getByRole("button", { name: "Mark water done for Thyme " + n, exact: true });
    await expect(done(1)).toBeVisible();
    const hit = await done(1).boundingBox();
    if (!hit) throw Error("No Done target");
    const tap = () => page.touchscreen.tap(hit.x + hit.width / 2, hit.y + hit.height / 2);
    await tap();
    await page.waitForFunction(
      () => !document.querySelector('button[aria-label="Mark water done for Thyme 1"]'),
    );
    // Reproduce a retap just outside the old 350 ms guard on a busy phone.
    await page.waitForTimeout(420);
    await tap();
    await expect(done(2)).toBeEnabled();
    expect((await f.db.query("SELECT plant_id FROM care_log WHERE plant_id=ANY($1)", [f.ids])).rows).toEqual([
      { plant_id: f.ids[0] },
    ]);
    await tap();
    await expect(done(2)).toHaveCount(0);
    await expect(done(3)).toBeEnabled();
    expect(
      (await f.db.query("SELECT plant_id FROM care_log WHERE plant_id=ANY($1)", [f.ids])).rows
        .map((row) => row.plant_id)
        .sort(),
    ).toEqual(f.ids.slice(0, 2).sort());
  } finally {
    await f.dispose();
  }
});

test("a slow redraw cannot spend the touch guard before the next row appears", async ({ page }) => {
  const f = await fixtureGarden(page, { name: "Ivy", count: 3 });
  try {
    await page.goto("/");
    const done = (n: number) =>
      page.getByRole("button", { name: "Mark water done for Ivy " + n, exact: true });
    await expect(done(1)).toBeVisible();
    const hit = await done(1).boundingBox();
    if (!hit) throw Error("No Done target");
    const spot = { x: hit.x + hit.width / 2, y: hit.y + hit.height / 2 };
    const tap = () => page.touchscreen.tap(spot.x, spot.y);
    // Stall the browser between the DOM update and the first paint, without
    // spinning the CPU. Only this test intercepts the synchronous request.
    const pause = "**/__test/hold-next-frame";
    await page.route(pause, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.fulfill({ status: 200, body: "ready" });
    });
    await done(1).evaluate((first) => {
      const observer = new MutationObserver(() => {
        if (first.isConnected) return;
        observer.disconnect();
        const delay = new XMLHttpRequest();
        delay.open("GET", "/__test/hold-next-frame", false);
        delay.send();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    const stalled = page.waitForRequest(pause);
    await tap();
    await stalled;
    await expect(done(1)).toHaveCount(0);
    // A tap during reflow can land on empty space and give a false pass.
    await page.waitForFunction(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest("button")?.ariaLabel === "Mark water done for Ivy 2",
      spot,
    );
    await tap();
    await expect(done(2)).toBeEnabled();
    const logs = () =>
      f.db.query("SELECT plant_id FROM care_log WHERE plant_id=ANY($1)", [f.ids]).then((r) => r.rows);
    expect(await logs()).toEqual([{ plant_id: f.ids[0] }]);
    await tap();
    await expect(done(2)).toHaveCount(0);
    await expect(done(3)).toBeEnabled();
    expect(await logs()).toHaveLength(2);
  } finally {
    await f.dispose();
  }
});

test("pull and keyboard refresh share a real pending interval and preserve an unsent note", async ({
  page,
}) => {
  const fixture = await fixtureGarden(page, { name: "Dill" });
  const scripts = Promise.withResolvers<void>();
  let release: () => void = () => {};
  try {
    const path = "/plants/" + fixture.ids[0];
    // The server-rendered editor can accept typing before React is ready.
    await page.route(/\/_next\/static\/.*\.js(?:\?|$)/, async (route) => {
      await scripts.promise;
      await route.continue();
    });
    await page.goto(path + "?tab=timeline", { waitUntil: "commit" });
    const note = page.getByRole("textbox", { name: "Journal note" });
    await note.fill("Keep this draft");
    await note.blur();
    scripts.resolve();
    await expect(page.getByRole("button", { name: "Add note", exact: true })).toBeEnabled();
    await page.evaluate(() => window.scrollTo(0, 0));
    const refresh = page.getByRole("button", { name: "Refresh", exact: true });
    const header = page.getByRole("banner");
    const nav = page.locator("[data-bottom-nav]:visible");
    const positions = async () => [await header.boundingBox(), await nav.boundingBox()];
    const chrome = await positions();
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requests = 0;
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        if (route.request().headers().rsc === "1") {
          requests++;
          await blocked;
        }
        await route.continue();
      },
    );
    const send = (type: string, dy = 0, dx = 0, count = 1, selector = "main") =>
      page.evaluate(
        ({ type, dy, dx, count, selector }) => {
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.defineProperty(event, "touches", {
            value: Array.from({ length: count }, (_, identifier) => ({
              identifier,
              clientY: 120 + dy,
              clientX: 80 + dx,
            })),
          });
          Array.from(document.querySelectorAll(selector))
            .find((el) => el.getClientRects().length)!
            .dispatchEvent(event);
        },
        { type, dy, dx, count, selector },
      );
    const armed = page.getByRole("status").filter({ hasText: "Release to refresh" });
    for (const [x, y, count, selector] of [
      [0, 158, 1, "main"],
      [190, 170, 1, "main"],
      [0, 200, 2, "main"],
      [0, 210, 1, "textarea"],
    ] as const) {
      await send("touchstart", 0, 0, 1, selector);
      await send("touchmove", y, x, count, selector);
      await expect(armed).toHaveCount(0);
      await send("touchend", 0, 0, 0, selector);
    }
    await send("touchstart");
    await send("touchmove", 200);
    await expect(armed).toHaveCount(1);
    await send("touchmove", 54);
    await expect(armed).toHaveCount(0);
    await send("touchend", 0, 0, 0);
    await send("touchstart");
    await send("touchmove", 166);
    await send("touchcancel", 0, 0, 0);
    await expect(armed).toHaveCount(0);
    expect(requests).toBe(0);
    await send("touchstart");
    await send("touchmove", 160);
    await expect(armed).toHaveCount(1);
    expect(await positions()).toEqual(chrome);
    await send("touchend", 0, 0, 0);
    await expect(refresh).toBeDisabled();
    await expect.poll(() => requests).toBe(1);
    // Hold the actual RSC response past both old cosmetic timer deadlines.
    await page.waitForTimeout(950);
    await expect(refresh).toHaveAttribute("aria-busy", "true");
    await send("touchstart");
    await send("touchmove", 200);
    await send("touchend", 0, 0, 0);
    release();
    await expect(refresh).toBeEnabled();
    expect(requests).toBe(1);
    await expect(note).toHaveValue("Keep this draft");
    await refresh.press("Enter");
    await expect.poll(() => requests).toBe(2);
    await expect(refresh).toBeEnabled();
    await expect(note).toHaveValue("Keep this draft");
  } finally {
    scripts.resolve();
    release();
    await fixture.dispose();
  }
});

test("after reload, Timeline can undo only current care and Overview can reopen a completed one-off", async ({
  page,
}, info) => {
  const {
    db,
    ids: [id],
    owner,
    dispose,
  } = await fixtureGarden(page, { name: "Violet" });
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  try {
    await db.query("INSERT INTO tasks (id,user_id,plant_id,title,due_at) VALUES($1,$2,$3,$4,$5)", [
      crypto.randomUUID(),
      owner,
      id,
      "Check roots",
      Date.now() - 1000,
    ]);
    const schedule = async () =>
      (await db.query("SELECT next_due_at,last_completed_at FROM schedules WHERE plant_id=$1", [id])).rows;
    const before = await schedule();
    const path = "/plants/" + id;
    await page.goto("/");
    await button("Mark water done for Violet 1").press("Enter");
    await expect(button("Mark water done for Violet 1")).toHaveCount(0);
    await button("Mark Check roots done for Violet 1").press("Enter");
    await expect(button("Mark Check roots done for Violet 1")).toHaveCount(0);
    await page.goto(path + "?tab=timeline");
    const undo = button(/Undo water completion/);
    await undo.press("Enter");
    await expect(button("Cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(undo).toBeFocused();
    expect(await schedule()).not.toEqual(before);
    await undo.press("Enter");
    await expect(page.getByRole("dialog")).toContainText("due date");
    await evidence(page, info, "timeline-undo");
    await button("Undo care").press("Enter");
    await expect(page.getByRole("tabpanel", { name: "Timeline" }).getByRole("status")).toHaveText(
      "Care restored.",
    );
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(undo).toHaveCount(0);
    expect(await schedule()).toEqual(before);
    await page.getByRole("tab", { name: "Overview" }).click();
    const completed = page.getByRole("tabpanel", { name: "Overview" }).getByText("Completed one-offs (1)");
    await expect(completed).toBeVisible();
    await completed.press("Enter");
    await button(/Reopen Check roots/).press("Enter");
    await expect(button("Mark Check roots done for Violet 1")).toBeVisible();
    expect((await db.query("SELECT completed_at FROM tasks WHERE plant_id=$1", [id])).rows).toEqual([
      { completed_at: null },
    ]);
    await button("Mark water done for Violet 1").click();
    await expect(button("Undo")).toBeVisible();
    await db.query("UPDATE schedules SET interval_days=9 WHERE plant_id=$1", [id]);
    await page.goto(path + "?tab=timeline");
    await expect(button(/Delete water entry/)).toBeVisible();
    await expect(undo).toHaveCount(0);
  } finally {
    await dispose();
  }
});

test("offline Done needs an explicit retry and a focused Undo survives its normal expiry", async ({
  page,
  context,
}) => {
  const { db, ids, dispose } = await fixtureGarden(page, { name: "Ivy" });
  const done = page.getByRole("button", { name: "Mark water done for Ivy 1" });
  const count = async () => (await db.query("SELECT id FROM care_log WHERE plant_id=$1", [ids[0]])).rowCount;
  try {
    await page.clock.install();
    await page.goto("/");
    await expect(done).toBeVisible();
    await context.setOffline(true);
    try {
      await done.press("Enter");
      await expect(page.getByRole("alert").filter({ hasText: /retry/i })).toBeVisible();
      await expect(done).toBeEnabled();
      expect(await count()).toBe(0);
    } finally {
      await context.setOffline(false);
    }
    await page.clock.fastForward(2000);
    expect(await count()).toBe(0);
    await done.press("Enter");
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeVisible();
    expect(await count()).toBe(1);
    await undo.focus();
    await expect(undo).toBeFocused();
    // Returning to the window must not restart expiry under the keyboard.
    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });
    await page.clock.fastForward(10000);
    await expect(undo).toBeFocused();
    await page.keyboard.press("Enter");
    // Done can still be painted from the previous render. Wait for the
    // confirmed Undo before checking the restored task and durable state.
    await expect(page.getByText("Care restored", { exact: true }).first()).toBeVisible();
    await expect(done).toBeVisible();
    await expect(done).toBeEnabled();
    expect(await count()).toBe(0);
  } finally {
    await dispose();
  }
});

test("leaving Today during a delayed Done response preserves the new route and one completion", async ({
  page,
}) => {
  const { db, ids, dispose } = await fixtureGarden(page, { name: "Sage" });
  try {
    await page.goto("/");
    await page.evaluate(() => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        const response = await original(input, init);
        if (init?.method === "POST" && new URL(response.url).pathname === "/") {
          window.fetch = original;
          await new Promise<void>((resolve) => {
            window.addEventListener("release-response", () => resolve(), { once: true });
            document.documentElement.dataset.waiting = "yes";
          });
        }
        return response;
      };
    });
    const done = page.getByRole("button", { name: "Mark water done for Sage 1" });
    await done.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-waiting", "yes");
    await expect(done).toHaveAttribute("aria-busy", "true");
    await page.getByRole("link", { name: "Garden", exact: true }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("release-response")));
    await expect(page).toHaveURL(/\/plants$/);
    await expect(page.getByRole("link", { name: /Sage 1/ })).toBeVisible();
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("main")).toContainText("Nothing due today");
    await expect(done).toHaveCount(0);
    expect((await db.query("SELECT id FROM care_log WHERE plant_id=$1", [ids[0]])).rowCount).toBe(1);
  } finally {
    await dispose();
  }
});
