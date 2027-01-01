import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { interruptAction, fixtureGarden, evidence, dropSaveResponse } from "./garden";

function button(page: Page, name: string | RegExp) {
  return page.getByRole("button", { name, exact: typeof name === "string" });
}
async function pick(
  page: Page,
  expected: string,
  payload: { name: string; mimeType: string; buffer: Buffer },
) {
  const file = page.waitForEvent("filechooser");
  // Keep the pointer down beyond the next animation frame. A focus scroll
  // during a press can otherwise silently redirect the click in WebKit.
  await button(page, expected).click({ delay: 140 });
  const chooser = await file;
  await chooser.setFiles(payload);
}
async function image() {
  return {
    name: "leaf.png",
    mimeType: "image/png",
    buffer: await sharp({ create: { width: 100, height: 120, channels: 3, background: "#27603d" } })
      .png()
      .toBuffer(),
  };
}

test("a slow startup keeps the photo chooser and standalone editor disabled until they can handle input", async ({
  page,
}) => {
  const fixture = await fixtureGarden(page);
  const script = /\/_next\/static\/.*\.js(?:\?|$)/;
  try {
    await page.route(script, (route) => route.abort());
    await page.goto("/plants/new");
    const choose = button(page, "Pick from library");
    await expect(choose).toBeDisabled();
    await expect(button(page, "Take a photo")).toBeDisabled();
    await expect(page.getByRole("textbox", { name: "Nickname", exact: true })).toBeDisabled();
    await expect(button(page, "Save plant")).toBeDisabled();
    const href = "/plants/" + fixture.ids[0] + "/edit";
    await page.goto(href);
    const nickname = page.getByRole("textbox", { name: "Plant name", exact: true });
    await expect(nickname).toBeDisabled();
    await expect(button(page, "Save changes")).toBeDisabled();
    await page.unroute(script);
    await page.reload();
    await expect(nickname).toBeEnabled();
    await expect(nickname).toHaveValue("Fern 1");
    await page.goto("/plants/new");
    await expect(choose).toBeEnabled();
    expect(
      (await fixture.db.query("SELECT nickname FROM plants WHERE id=$1", [fixture.ids[0]])).rows,
    ).toEqual([{ nickname: "Fern 1" }]);
  } finally {
    await fixture.dispose();
  }
});

test("Add by photo without AI handles decode failure, a repeated file and a lost save response", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0 });
  try {
    await page.goto("/plants/new");
    const photo = await image();
    await pick(page, "Pick from library", { ...photo, buffer: Buffer.from("no pixels") });
    await expect(page.getByRole("alert").filter({ hasText: "Could not open" })).toBeVisible();
    await pick(page, "Pick from library", photo);
    const nickname = page.getByRole("textbox", { name: "Nickname", exact: true });
    await nickname.fill("Lemon fern");
    await button(page, "Change photo").click();
    await expect(nickname).toHaveValue("Lemon fern");
    await button(page, "Keep photo").tap();
    await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible();
    await button(page, "Change photo").click();
    await pick(page, "Pick from library", photo);
    await expect(nickname).toHaveValue("Lemon fern");
    await button(page, "Gifted").click();
    const selected = button(page, "Gifted");
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    await evidence(page, info, "add-photo");
    await dropSaveResponse(page, "/plants/new");
    await nickname.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "confirm the save" })).toBeVisible();
    const saved = () =>
      fixture.db.query(
        "SELECT p.id,acquisition_source,ph.id AS cover FROM plants p LEFT JOIN photos ph ON ph.plant_id=p.id AND ph.id=p.hero_photo_id WHERE nickname='Lemon fern' AND p.user_id=$1",
        [fixture.owner],
      );
    const first = await saved();
    expect(first.rowCount).toBe(1);
    expect(first.rows[0].cover).toBeTruthy();
    expect(first.rows[0].acquisition_source).toBe("gifted");
    fixture.ids.push(first.rows[0].id);
    await expect(nickname).toHaveValue("Lemon fern");
    await button(page, "Save plant").click();
    await expect(page.getByRole("heading", { name: "Lemon fern" })).toBeVisible();
    expect((await saved()).rows).toEqual(first.rows);
    await expect(page).toHaveURL(new RegExp("/plants/" + first.rows[0].id + "$"));
  } finally {
    await fixture.dispose();
  }
});

test("AI identification requires review, keeps a correction and supports an interrupted request", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { count: 0, ai: true });
  try {
    await page.goto("/plants/new");
    const photo = await image();
    await pick(page, "Pick from library", photo);
    await expect(page.getByRole("alert").filter({ hasText: "Low confidence" })).toBeVisible();
    const candidate = button(page, /Fixture fern/);
    await expect(candidate).toHaveAttribute("aria-pressed", "false");
    await candidate.tap();
    await expect(candidate).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("textbox", { name: "Or enter the species yourself" }).fill("Test fern");
    await expect(candidate).toHaveAttribute("aria-pressed", "false");
    await button(page, "Continue").click();
    const nickname = page.getByRole("textbox", { name: "Nickname", exact: true });
    await expect(nickname).toHaveAttribute("placeholder", "Test fern");
    await nickname.fill("Bright fern");
    await button(page, "Back").click();
    await expect(page.getByRole("textbox", { name: "Or enter the species yourself" })).toHaveValue(
      "Test fern",
    );
    await button(page, "Change photo").click();
    await interruptAction(page, "/plants/new");
    await pick(page, "Pick from library", photo);
    await expect(page.getByRole("alert").filter({ hasText: "Identification unavailable" })).toBeVisible();
    await expect(nickname).toHaveValue("Bright fern");
    await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible();
    await button(page, "Retry identification").click();
    await expect(page.getByRole("alert").filter({ hasText: "Low confidence" })).toBeVisible();
    await evidence(page, info, "add-review");
    await button(page, "Remove photo").click();
    await expect(nickname).toHaveValue("Bright fern");
    await expect(page.getByRole("img", { name: "Your photo" })).toHaveCount(0);
  } finally {
    await fixture.dispose();
  }
});

test("photo suggestions are deliberate and a later guide supersedes a slow request", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { name: "Orchid", ai: true });
  try {
    const [id] = fixture.ids;
    const path = "/plants/" + id;
    await page.goto(path);
    const library = button(page, "Pick from library");
    await library.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        library.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }),
      )
      .toBe(true);
    await pick(page, "Pick from library", await image());
    const requestCount = async (site: string) =>
      (await fixture.db.query("SELECT * FROM audit_log WHERE plant_id=$1 AND call_site=$2", [id, site]))
        .rowCount;
    const check = button(page, "Check photo");
    await expect(check).toBeVisible();
    expect(await requestCount("diagnosePlant")).toBe(0);
    await interruptAction(page, path);
    await check.click();
    await expect(button(page, "Retry check")).toBeVisible();
    expect(await requestCount("diagnosePlant")).toBe(0);
    await button(page, "Retry check").click();
    await expect(page.getByText("Look under the newest leaf.")).toBeVisible();
    await expect(page.getByText("Possible issues")).toBeVisible();
    expect(await requestCount("diagnosePlant")).toBe(1);
    expect((await fixture.db.query("SELECT * FROM photos WHERE plant_id=$1", [id])).rowCount).toBe(0);
    await evidence(page, info, "health");
    await pick(page, "Replace photo", await image());
    await expect(page.getByText("Look under the newest leaf.")).toHaveCount(0);
    await button(page, "Clear photo").tap();
    await expect(library).toBeVisible();
    await page.getByRole("tab", { name: "Care" }).click();
    await button(page, "Repot guide").click();
    await expect(page.getByText("Preparing Repot guide…")).toBeVisible();
    await button(page, "Prune guide").click();
    await expect(page.getByText("How to prune")).toBeVisible();
    await expect.poll(() => requestCount("generateCareGuide")).toBe(2);
    await expect(page.getByText("How to repot")).toHaveCount(0);
    await button(page, "Repot guide").click();
    await button(page, "Ignore pending guide").click();
    await expect.poll(() => requestCount("generateCareGuide")).toBe(3);
    await expect(page.getByText("How to repot")).toHaveCount(0);
    await interruptAction(page, path);
    await button(page, "Mist guide").click();
    await button(page, "Retry Mist guide").click();
    await expect(page.getByText("How to mist")).toBeVisible();
    await page.goto("/settings/audit");
    await expect(page.getByText("Care guide", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Plant diagnosis", { exact: true }).first()).toBeVisible();
    await evidence(page, info, "audit");
  } finally {
    await fixture.dispose();
  }
});

test("propagation creates one cutting and keeps parent links after a failed advance and graduation", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { name: "Birch" });
  try {
    const [parent] = fixture.ids;
    let submissions = 0;
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        request.headers()["next-action"] &&
        new URL(request.url()).pathname === "/plants/" + parent
      )
        submissions++;
    });
    await page.goto("/plants/" + parent);
    await expect(button(page, "Propagate")).toBeEnabled();
    await button(page, "Propagate").evaluate((el) => {
      (el as HTMLButtonElement).click();
      (el as HTMLButtonElement).click();
    });
    await expect(button(page, "Mark potted up")).toBeVisible();
    const children = await fixture.db.query("SELECT id FROM plants WHERE parent_plant_id=$1", [parent]);
    expect(children.rowCount).toBe(1);
    expect(submissions).toBe(1);
    const id = children.rows[0].id;
    const stage = async () =>
      (await fixture.db.query("SELECT propagation_stage AS stage FROM plants WHERE id=$1", [id])).rows[0]
        .stage;
    await interruptAction(page, "/plants/" + id);
    await button(page, "Mark potted up").tap();
    await expect(page.getByRole("alert").filter({ hasText: "Retry" })).toBeVisible();
    expect(await stage()).toBe("rooting");
    await button(page, "Mark potted up").press("Enter");
    await expect(button(page, "Mark established")).toBeVisible();
    expect(await stage()).toBe("potted");
    await button(page, "Mark established").press("Enter");
    await expect(button(page, "Graduate to garden")).toBeVisible();
    expect(await stage()).toBe("established");
    await evidence(page, info, "propagation");
    await button(page, "Graduate to garden").press("Enter");
    await expect(button(page, "Propagate")).toBeVisible();
    expect(await stage()).toBeNull();
    await page.getByRole("link", { name: "Open parent plant" }).click();
    await expect(page).toHaveURL(new RegExp(parent + "$"));
    await page.getByRole("link", { name: "Birch 1 cutting" }).click();
    await expect(page).toHaveURL(new RegExp(id + "$"));
  } finally {
    await fixture.dispose();
  }
});

test("journal draft survives tabs and a lost response, with an idempotent retry and history-only deletion", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { ai: true });
  const id = fixture.ids[0];
  const target = "/plants/" + id;
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const note = page.getByRole("textbox", { name: "Journal note" });
  const saved = () => fixture.db.query("SELECT id FROM notes WHERE plant_id=$1", [id]);
  const schedule = async () =>
    (await fixture.db.query("SELECT * FROM schedules WHERE plant_id=$1", [id])).rows;
  const body = "A new leaf appeared\nUnder the stem";
  try {
    await fixture.db.query(
      "INSERT INTO care_log(id,user_id,plant_id,task_type,action,occurred_at) VALUES(gen_random_uuid(),$1,$2,'water','snooze',$3)",
      [fixture.owner, id, Date.now() - 120000],
    );
    const original = await schedule();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(target + "?tab=unknown");
    await expect(tab("Overview")).toHaveAttribute("aria-selected", "true");
    await tab("Overview").press("ArrowRight");
    await expect(tab("Timeline")).toBeFocused();
    await note.fill(body);
    await tab("Photos").click();
    await expect(page).toHaveURL(/tab=photos/);
    await expect(tab("Photos")).toHaveAttribute("aria-selected", "true");
    await tab("Timeline").click();
    await expect(note).toHaveValue(body);
    await page.evaluate(() => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        const response = await original(input, init);
        if (init?.method === "POST") {
          window.fetch = original;
          await response.arrayBuffer();
          throw new TypeError("Fixture dropped response");
        }
        return response;
      };
    });
    await button(page, "Add note").click();
    await expect(page.getByRole("alert").filter({ hasText: "retry" })).toBeVisible();
    expect((await saved()).rowCount).toBe(1);
    await expect(note).toHaveValue(body);
    await note.press("Control+Enter");
    await expect(note).toHaveValue("");
    expect((await saved()).rowCount).toBe(1);
    await expect(page).toHaveURL(/tab=timeline/);
    const remove = button(page, /Delete note /);
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeVisible();
    await expect(remove).toBeInViewport();
    const hit = await remove.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      return el.contains(top)
        ? "button"
        : [
            y,
            height,
            top?.tagName,
            top?.closest("li,header,nav,footer")?.tagName,
            top?.getAttribute("role"),
          ].join(" ");
    });
    expect(hit).toBe("button");
    await evidence(page, info, "timeline");
    await remove.press("Enter");
    await expect(button(page, "Cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(remove).toBeFocused();
    expect((await saved()).rowCount).toBe(1);
    await remove.tap();
    await button(page, "Delete note").click();
    await expect(remove).toHaveCount(0);
    await expect(note).toBeFocused();
    expect((await saved()).rowCount).toBe(0);
    const history = button(page, /Delete water entry/);
    await history.click();
    await expect(page.getByRole("dialog")).toContainText("stay unchanged");
    await button(page, "Remove entry").press("Enter");
    await expect(history).toHaveCount(0);
    await expect(note).toBeFocused();
    expect(await schedule()).toEqual(original);
  } finally {
    await fixture.dispose();
  }
});

test("a lost photo upload response can be retried without a second file or cover", async ({ page }, info) => {
  const fixture = await fixtureGarden(page, { name: "Rowan" });
  const id = fixture.ids[0],
    path = "/plants/" + id;
  const photos = async () =>
    (
      await fixture.db.query(
        "SELECT ph.id,p.hero_photo_id FROM photos ph JOIN plants p ON p.id=ph.plant_id WHERE ph.plant_id=$1",
        [id],
      )
    ).rows;
  try {
    await page.goto(path + "?tab=photos");
    // Plain HTTP on a trusted LAN may only have getRandomValues.
    await page.evaluate(() =>
      Object.defineProperty(crypto, "randomUUID", { configurable: true, value: undefined }),
    );
    await dropSaveResponse(page, path);
    await pick(page, "Add photo", await image());
    await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    const committed = await photos();
    expect(committed).toHaveLength(1);
    expect(committed[0].hero_photo_id).toBe(committed[0].id);
    await evidence(page, info, "photo-lost-response");
    await button(page, "Retry upload").press("Enter");
    await expect(button(page, "View photo 1")).toBeVisible();
    await expect(button(page, "View photo 2")).toHaveCount(0);
    await expect(button(page, "Add photo")).toBeFocused();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    expect(await photos()).toEqual(committed);
  } finally {
    await fixture.dispose();
  }
});

test("photo cover, full-size retry, dismissal and replacement agree in Timeline, hero and Garden", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page, { name: "Cover" });
  const id = fixture.ids[0];
  const target = "/plants/" + id;
  const hero = page.locator("main aside img").first();
  const cover = async () =>
    (await fixture.db.query("SELECT hero_photo_id AS id FROM plants WHERE id=$1", [id])).rows[0].id;
  const upload = async (background: string) => {
    const buffer = await sharp({ create: { width: 160, height: 120, channels: 3, background } })
      .png()
      .toBuffer();
    await pick(page, "Add photo", { name: "cover.png", mimeType: "image/png", buffer });
    await expect(button(page, "Add photo")).toBeEnabled();
  };
  try {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto(target + "?tab=photos");
    await upload("#0a0c0d");
    await expect(button(page, "View photo 1")).toBeVisible();
    const first = await cover();
    expect(first).toBeTruthy();
    await expect(hero).toHaveAttribute("src", new RegExp(first));
    await upload("#fafafa");
    await expect(button(page, "View photo 2")).toBeVisible();
    const second = await cover();
    expect(first === second).toBe(false);
    await expect(hero).toHaveAttribute("src", new RegExp(second));
    await expect(button(page, "Set photo 1 as cover")).toHaveAttribute("aria-pressed", "true");
    await evidence(page, info, "photos-light-320");
    const view = button(page, "View photo 1");
    await page.route(
      (url) => url.pathname.endsWith(second + "-full.webp"),
      (route) => route.abort(),
      { times: 1 },
    );
    await view.press("Enter");
    const retry = button(page, "Retry photo");
    await expect(retry).toBeVisible();
    await retry.click();
    await expect
      .poll(() =>
        page
          .getByRole("dialog")
          .locator("img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    await page.keyboard.press("ArrowRight");
    const enlarged = page.getByRole("dialog").locator("img");
    await expect(enlarged).toHaveAttribute("src", new RegExp(first + "-full.webp"));
    await button(page, "Previous photo").tap();
    await expect(enlarged).toHaveAttribute("src", new RegExp(second + "-full.webp"));
    await page.keyboard.press("Escape");
    await expect(view).toBeFocused();
    await button(page, "Set photo 2 as cover").click();
    await expect(hero).toHaveAttribute("src", new RegExp(first));
    expect(await cover()).toBe(first);
    await page.getByRole("tab", { name: "Timeline" }).click();
    await expect(page.getByRole("tabpanel", { name: "Timeline" }).locator("img")).toHaveCount(2);
    await page.goto("/plants");
    await expect(page.locator('main a[href^="' + target + '"] img').first()).toHaveAttribute(
      "src",
      new RegExp(first + "-thumb.webp$"),
    );
    await page.goto(target + "?tab=photos");
    await expect(hero).toHaveAttribute("src", new RegExp(first + "-card.webp$"));
    await expect(button(page, "View photo 2").locator("img")).toHaveAttribute(
      "src",
      new RegExp(first + "-thumb.webp$"),
    );
    await evidence(page, info, "photos-dark-320");
    await button(page, "Delete photo 2").click();
    await button(page, "Cancel").click();
    expect(await cover()).toBe(first);
    await interruptAction(page, target);
    await button(page, "Delete photo 2").tap();
    await button(page, "Delete photo").click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Refresh before retrying");
    expect(await fixture.db.query("SELECT id FROM photos WHERE plant_id=$1", [id])).toMatchObject({
      rowCount: 2,
    });

    let actionCalls = 0;
    let markResponseReady!: () => void;
    let releaseResponse!: () => void;
    const responseReady = new Promise<void>((resolve) => (markResponseReady = resolve));
    const responseHold = new Promise<void>((resolve) => (releaseResponse = resolve));
    const actionPath = (url: URL) => url.pathname === target;
    await page.route(actionPath, async (route) => {
      if (route.request().method() !== "POST" || !route.request().headers()["next-action"])
        return route.fallback();
      actionCalls++;
      const response = await route.fetch();
      markResponseReady();
      await responseHold;
      await route.fulfill({ response });
    });
    try {
      await button(page, "Delete photo 2").click();
      await button(page, "Delete photo").click();
      await responseReady;
      await expect(page.getByText("Deleting photo…")).toBeVisible();
      await expect(button(page, "Delete photo 1")).toBeDisabled();
      await button(page, "Delete photo 1").dispatchEvent("click");
      expect(actionCalls).toBe(1);
    } finally {
      releaseResponse();
      await page.unroute(actionPath);
    }
    await expect(hero).toHaveAttribute("src", new RegExp(second));
    await expect(button(page, "View photo 2")).toHaveCount(0);
    expect((await fixture.db.query("SELECT id FROM photos WHERE plant_id=$1", [id])).rows).toEqual([
      { id: second },
    ]);
    await button(page, "Delete photo 1").click();
    await button(page, "Delete photo").click();
    await expect(button(page, "View photo 1")).toHaveCount(0);
    await expect(hero).toHaveCount(0);
    expect(await cover()).toBe(null);
    await expect(button(page, "Add photo")).toBeFocused();
    await page.getByRole("tab", { name: "Timeline" }).click();
    await expect(page.getByRole("tabpanel", { name: "Timeline" }).locator("img")).toHaveCount(0);
  } finally {
    await fixture.dispose();
  }
});

for (const mode of ["dialog", "reloaded page"]) {
  test(
    "editing from a plant tab in the " + mode + " returns to the tab, then Back reaches the filtered garden",
    async ({ page }) => {
      const fixture = await fixtureGarden(page);
      const garden = "/plants?q=Fern";
      const target = "/plants/" + fixture.ids[0];
      try {
        await page.goto(garden);
        await page.locator("main a.plantcard").first().click();
        await page.getByRole("tab", { name: "Photos" }).click();
        const edit = page.getByRole("link", { name: "Edit", exact: true });
        await edit.press("Enter");
        await expect(page).toHaveURL(target + "/edit?tab=photos");
        if (mode === "reloaded page") await page.reload();
        await page.getByRole("textbox", { name: "Plant name" }).fill("Fern in the hall");
        await button(page, "Save changes").tap();
        await expect(page).toHaveURL(target + "?tab=photos");
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fern in the hall");
        await expect(edit).toBeFocused();
        await page.goBack();
        await expect(page).toHaveURL(garden);
        await expect(page.locator("main a.plantcard").first()).toContainText("Fern in the hall");
        await page.goForward();
        await expect(page).toHaveURL(target + "?tab=photos");
        await expect(page.getByRole("tab", { name: "Photos" })).toHaveAttribute("aria-selected", "true");
      } finally {
        await fixture.dispose();
      }
    },
  );
}

test("editor waits for a chosen cover and recovers from a bad photo without losing text", async ({
  page,
}) => {
  const fixture = await fixtureGarden(page);
  try {
    await page.goto("/plants/" + fixture.ids[0]);
    await page.getByRole("link", { name: "Edit", exact: true }).tap();
    const name = page.getByRole("textbox", { name: "Plant name" });
    await name.fill("Hall fern");
    await button(page, "Add photo").tap();
    await page.evaluate(() => {
      const decode = Image.prototype.decode;
      Image.prototype.decode = async function () {
        if (this.src.startsWith("blob:")) {
          Image.prototype.decode = decode;
          await new Promise<void>((resolve) =>
            window.addEventListener("resume-decode", () => resolve(), { once: true }),
          );
        }
        return decode.call(this);
      };
    });
    const photo = await image();
    await pick(page, "Pick from library", { ...photo, buffer: Buffer.from("no pixels") });
    const save = button(page, "Save changes");
    await expect(save).toBeDisabled();
    await page.evaluate(() => window.dispatchEvent(new Event("resume-decode")));
    await expect(page.getByRole("alert").filter({ hasText: "Could not open" })).toBeInViewport();
    await expect(name).toHaveValue("Hall fern");
    await expect(save).toBeEnabled();
    await pick(page, "Pick from library", photo);
    await expect(page.getByRole("img", { name: "New cover preview" })).toBeVisible();
    await button(page, "Remove selection").tap();
    await expect(button(page, "Add photo")).toBeFocused();
    await expect(name).toHaveValue("Hall fern");
  } finally {
    await fixture.dispose();
  }
});

test("Edit details exposes growing conditions, validates hidden fields and saves only deliberate changes", async ({
  page,
}, info) => {
  const fixture = await fixtureGarden(page);
  const id = fixture.ids[0];
  const path = "/plants/" + id;
  try {
    await page.setViewportSize({ width: 320, height: 620 });
    await page.goto(path);
    const edit = page.getByRole("link", { name: "Edit details", exact: true });
    await edit.click();
    const editor = page.getByRole("dialog", { name: "Edit plant" });
    const save = button(page, "Save changes");
    const diameter = editor.getByLabel("Pot diameter (cm)");
    await expect(diameter).toBeVisible();
    await diameter.fill("-1");
    await editor.getByText("Growing conditions", { exact: true }).click();
    await expect(diameter).toBeHidden();
    await expect(save).toBeInViewport({ ratio: 1 });
    await save.tap();
    await expect(diameter).toBeFocused();
    await expect(diameter).toHaveAttribute("aria-invalid", "true");
    await expect(editor.getByRole("alert")).toBeInViewport();
    await diameter.fill("12.5");
    await editor.getByText("Origin and notes", { exact: true }).click();
    await editor.getByRole("button", { name: "Gifted", exact: true }).tap();
    await editor.getByLabel("In your garden since").fill("2024-02-29");
    await editor.getByLabel("Notes", { exact: true }).fill("A gift from Maya");
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(editor.getByLabel("Notes", { exact: true })).toBeInViewport({ ratio: 1 });
    await evidence(page, info, "edit-origin");
    await fixture.db.query("UPDATE plants SET nickname='Fern in another tab' WHERE id=$1", [id]);
    await save.tap();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fern in another tab");
    await expect(edit).toBeFocused();
    await expect(page.getByText("A gift from Maya", { exact: true })).toBeVisible();
    const {
      rows: [plant],
    } = await fixture.db.query(
      "SELECT acquisition_source,acquisition_date,pot_diameter_cm FROM plants WHERE id=$1",
      [id],
    );
    expect(plant).toMatchObject({ acquisition_source: "gifted", pot_diameter_cm: 12.5 });
    expect(new Date(Number(plant.acquisition_date)).toISOString().slice(0, 10)).toBe("2024-02-29");
  } finally {
    await fixture.dispose();
  }
});

test("editor preserves unsaved work on Back, validates fields and keeps custom care through archive and restore", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const fixture = await fixtureGarden(page, { name: "Thyme" });
  const {
    db,
    owner,
    ids: [id],
  } = fixture;
  const {
    rows: [room],
  } = await db.query(
    "INSERT INTO rooms(id,user_id,name) VALUES(gen_random_uuid(),$1,'Test ledge') RETURNING id",
    [owner],
  );
  const target = "/plants/" + id;
  const care = target + "?tab=care";
  const name = page.getByRole("textbox", { name: "Plant name", exact: true });
  const edit = page.getByRole("link", { name: "Edit", exact: true });
  const species = "Testus aromaticus";
  const field = (label: string) => page.getByLabel(label, { exact: true });
  const stored = async () =>
    (
      await db.query(
        "SELECT nickname,room_id,placement,pot_type,pot_diameter_cm,soil_mix,light_condition,notes,archived_at FROM plants WHERE id=$1",
        [id],
      )
    ).rows[0];
  const intervals = async () =>
    (
      await db.query(
        "SELECT task_type,interval_days,next_due_at FROM schedules WHERE plant_id=$1 ORDER BY task_type",
        [id],
      )
    ).rows;
  try {
    const before = await intervals();
    await page.setViewportSize({ width: 320, height: 690 });
    await page.goto(care);
    await edit.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Edit plant" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("textbox", { name: "Plant name", exact: true })).toBeFocused();
    await expect(page).toHaveURL(/edit\?tab=care/);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Edit Thyme 1", level: 1 })).toBeVisible();
    await name.fill("   ");
    await name.press("Enter");
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert").filter({ hasText: "plant name" })).toBeInViewport();
    await name.fill("Draft Thyme");
    await button(page, "Cancel").click();
    await expect(page.getByRole("dialog")).toContainText("Discard unsaved");
    await page.keyboard.press("Escape");
    await expect(name).toHaveValue("Draft Thyme");
    let prompts = 0;
    page.on("dialog", async (dialog) => {
      prompts++;
      await dialog.dismiss();
    });
    await page.evaluate(() => window.history.back());
    await expect.poll(() => prompts).toBe(1);
    await expect(name).toHaveValue("Draft Thyme");
    await expect(page).toHaveURL(/edit\?tab=care/);
    await page.getByRole("link", { name: "Garden", exact: true }).click();
    await expect.poll(() => prompts).toBe(2);
    await expect(name).toHaveValue("Draft Thyme");
    await field("Plant emoji").fill("🌿");
    await field("Species").fill(species);
    await expect(page.getByText(/Changing species keeps/)).toBeVisible();
    await page.getByRole("radio", { name: "Test ledge", exact: true }).check();
    await field("Pot type").fill("Terracotta");
    await field("Pot diameter (cm)").fill("19.5");
    await field("Soil mix").fill("Loam");
    await field("Light").fill("Indirect");
    await button(page, /Outdoor/).click();
    await field("Notes").fill("On the ledge");
    await evidence(page, info, "edit-320");
    await interruptAction(page, target + "/edit");
    await button(page, "Save changes").click();
    await expect(page.getByRole("alert").filter({ hasText: "retry" })).toBeVisible();
    await expect(name).toHaveValue("Draft Thyme");
    expect((await stored()).nickname).toBe("Thyme 1");
    await button(page, "Save changes").click();
    await expect(page).toHaveURL(care);
    await expect(page.getByRole("tab", { name: "Care" })).toHaveAttribute("aria-selected", "true");
    expect(await intervals()).toEqual(before);
    expect(await stored()).toMatchObject({
      nickname: "Draft Thyme",
      room_id: room.id,
      placement: "outdoor",
      pot_type: "Terracotta",
      pot_diameter_cm: 19.5,
      soil_mix: "Loam",
      light_condition: "Indirect",
      notes: "On the ledge",
    });
    await edit.click();
    await page.getByText("Archive or delete", { exact: true }).click();
    await button(page, "Archive").click();
    const archive = page.getByRole("dialog", { name: "Archive Draft Thyme?" });
    await expect(archive).toContainText("reminders");
    await archive.getByRole("button", { name: "Archive plant" }).click();
    await expect(button(page, "Restore")).toBeVisible();
    expect((await stored()).archived_at).toBeTruthy();
    await page.goto("/");
    await expect(page.getByText("Draft Thyme", { exact: true })).toHaveCount(0);
    await page.goto("/plants?archived=1");
    await page
      .locator('main a[href^="' + target + '"]')
      .first()
      .click();
    await expect(page).toHaveURL(target);
    await expect(page.getByRole("main").getByText("Archived", { exact: true })).toBeVisible();
    await expect(button(page, /Mark water done/i)).toHaveCount(0);
    await page.getByRole("tab", { name: "Info", exact: true }).click();
    await page.getByRole("link", { name: "Restore or delete" }).click();
    await expect(button(page, "Restore")).toBeInViewport();
    await button(page, "Restore").click();
    await expect(page).toHaveURL(target + "?tab=info");
    await expect(edit).toBeFocused();
    await expect(button(page, "Archive plant")).toBeVisible();
    expect((await stored()).archived_at).toBe(null);
    expect(await intervals()).toEqual(before);
    await page.goto("/");
    await expect(page.getByRole("link", { name: /Draft Thyme/ }).first()).toBeVisible();
    await page.goto(target + "/edit");
    await expect(button(page, "Save changes")).toBeEnabled();
    await expect(button(page, "Delete")).toHaveCount(0);
    await page.getByRole("main").getByText("Archive or delete", { exact: true }).click();
    await button(page, "Delete").click();
    await expect(page.getByRole("dialog")).toContainText("Draft Thyme");
    await page.keyboard.press("Escape");
    expect((await stored()).nickname).toBe("Draft Thyme");
    await interruptAction(page, target + "/edit");
    await button(page, "Delete").click();
    await button(page, "Delete forever").click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("retry");
    expect((await stored()).nickname).toBe("Draft Thyme");
    await button(page, "Delete").click();
    await button(page, "Delete forever").click();
    await expect(page).toHaveURL("/plants");
    expect(await stored()).toBeUndefined();
    expect(await intervals()).toEqual([]);
  } finally {
    await db.query("DELETE FROM rooms WHERE id=$1", [room.id]);
    await fixture.dispose();
  }
});

test("Escape at first focus in a confirmation keeps the schedule and returns to Delete", async ({ page }) => {
  const fixture = await fixtureGarden(page);
  const id = fixture.ids[0];
  const read = async () => (await fixture.db.query("SELECT * FROM schedules WHERE plant_id=$1", [id])).rows;
  try {
    const before = await read();
    expect(before).toHaveLength(1);
    await page.goto("/plants/" + id + "?tab=care");
    const care = page.getByRole("tabpanel", { name: "Care", exact: true });
    const edit = care.getByLabel("Edit Water schedule", { exact: true });
    await expect(care).toBeVisible();
    await expect(edit).toHaveAttribute("id", "schedule-" + before[0].id);
    await expect(page.getByLabel("Edit Water schedule", { exact: true })).toHaveCount(1);
    await edit.click();
    await expect(page.getByLabel("Edit Water schedule", { exact: true })).toHaveCount(1);
    const remove = button(page, "Delete water schedule");
    await expect(remove).toBeEnabled();
    // Exercise the very first key event, before a second render can
    // register the new dialog as the topmost dismissible layer.
    await page.evaluate(() => {
      function dismiss(event: FocusEvent) {
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.closest('[role="dialog"]')) return;
        document.removeEventListener("focusin", dismiss, true);
        document.documentElement.dataset.firstConfirmationFocus = target.textContent?.trim();
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      document.addEventListener("focusin", dismiss, true);
    });
    await remove.click();
    await expect(page.locator("html")).toHaveAttribute("data-first-confirmation-focus", "Cancel");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(remove).toBeFocused();
    expect(await read()).toEqual(before);
  } finally {
    await fixture.dispose();
  }
});

test("schedule editor supports temporary blanks, custom care, failed toggle and reviewed optimization", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const fixture = await fixtureGarden(page, { ai: true });
  const id = fixture.ids[0];
  const target = "/plants/" + id;
  const care = target + "?tab=care";
  const editor = page.getByRole("tabpanel", { name: "Care" });
  const every = editor.getByLabel("Every (days)");
  const water = editor.getByLabel("water interval in days");
  const task = editor.getByLabel("Task", { exact: true });
  const add = button(page, "Add schedule");
  const schedules = async () =>
    (
      await fixture.db.query(
        "SELECT task_type AS task,interval_days AS days,enabled FROM schedules WHERE plant_id=$1 ORDER BY task_type",
        [id],
      )
    ).rows;
  try {
    await page.goto(care);
    await expect(task).not.toHaveValue("water");
    await expect(add).toBeEnabled();
    await task.selectOption("water");
    await expect(add).toBeDisabled();
    await expect(editor.getByText(/Already scheduled/)).toBeVisible();
    // WebKit used to collapse the native picker to 24px and offset its label.
    await page.evaluate(() => document.fonts.ready);
    const [picker, interval] = await Promise.all([task.boundingBox(), every.boundingBox()]);
    expect(picker!.height).toBeGreaterThanOrEqual(44);
    expect(picker!.height).toBe(interval!.height);
    expect(picker!.y).toBe(interval!.y);
    expect(Math.abs(picker!.width - interval!.width)).toBeLessThan(1);
    const labels = await editor
      .locator('label[for="new-task"], label[for="new-days"]')
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
    expect(labels).toHaveLength(2);
    expect(labels[0]).toBe(labels[1]);
    await task.focus();
    await page.keyboard.press("Tab");
    await expect(every).toBeFocused();
    await editor.getByLabel("Edit Water schedule", { exact: true }).click();
    await expect(water).toBeVisible();
    await water.fill("");
    await expect(water).toHaveValue("");
    await water.press("Enter");
    await expect(water).toBeFocused();
    await water.fill("3.5");
    await water.press("Enter");
    expect((await schedules())[0].days).toBe(7);
    await water.fill("11");
    await water.press("Enter");
    await expect(editor.getByText(/Every 11 days · next/)).toBeVisible();
    expect((await schedules())[0].days).toBe(11);
    await task.selectOption("repot");
    await expect(every).toHaveValue("90");
    await every.fill("5");
    await add.click();
    await expect(every).toBeFocused();
    expect(await schedules()).toHaveLength(1);
    await task.selectOption("custom");
    await every.fill("15");
    const custom = editor.getByLabel("Custom task name");
    await custom.fill("Check support");
    await custom.press("Enter");
    await editor.getByLabel("Edit Check support schedule", { exact: true }).click();
    await expect(editor.getByLabel("Check support interval in days")).toBeVisible();
    await expect(editor.getByLabel("Check support interval in days")).toHaveValue("15");
    await custom.fill("Check support");
    await expect(add).toBeDisabled();
    const toggle = editor.getByRole("switch", { name: /Check support/i });
    await interruptAction(page, target);
    await toggle.click();
    await expect(editor.getByRole("alert")).toContainText("Try again");
    await expect(toggle).toBeChecked();
    expect((await schedules())[0].enabled).toBe(true);
    await toggle.press("Space");
    await expect(toggle).not.toBeChecked();
    await expect(editor.getByText(/Every 15 days · paused/)).toBeVisible();
    const original = await schedules();
    await button(page, "Optimize").click();
    const changes = editor.getByText("Choose schedule changes");
    await expect(changes).toBeVisible();
    await expect(editor.getByText(/11 days .*→ 9 days/)).toBeVisible();
    expect(await schedules()).toEqual(original);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(changes).toHaveCount(0);
    expect(await schedules()).toEqual(original);
    await button(page, "Optimize").click();
    await editor.getByRole("checkbox", { name: /mist/i }).uncheck();
    await evidence(page, info, "care-review");
    await button(page, "Apply selected").click();
    await expect(water).toHaveValue("9");
    expect(await schedules()).toEqual([original[0], { ...original[1], days: 9 }]);
    await button(page, "Undo schedule changes").click();
    await expect(water).toHaveValue("11");
    expect(await schedules()).toEqual(original);
    for (const label of ["water", "Check support"]) {
      const remove = button(page, "Delete " + label + " schedule");
      await remove.click();
      await expect(page.getByRole("dialog")).toContainText("history");
      if (label === "Check support") {
        // Simulate the previous deletion returning focus to the task
        // selector as the second dialog starts closing.
        await page.getByRole("dialog").evaluate((dialog) => {
          // The underlying tab panel is hidden from the accessibility tree.
          const field = document.getElementById("new-task");
          if (!(field instanceof HTMLSelectElement)) throw Error("Missing schedule task selector");
          const closing = new MutationObserver(() => {
            if (dialog.dataset.state !== "closed") return;
            closing.disconnect();
            field.focus({ preventScroll: true });
          });
          closing.observe(dialog, { attributes: true, attributeFilter: ["data-state"] });
        });
      }
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(remove).toBeFocused();
      await remove.press("Enter");
      await button(page, "Delete").click();
      await expect(remove).toHaveCount(0);
    }
    await expect(editor.getByText(/No schedules yet/)).toBeVisible();
    await expect(task).toBeFocused();
    await expect(page).toHaveURL(care);
    expect(await schedules()).toEqual([]);
  } finally {
    await fixture.dispose();
  }
});

test("Add and Edit preserve the garden, discard safely and save one reminder and one cover across retries", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const fixture = await fixtureGarden(page, { count: 0 });
  const { db, owner } = fixture;
  const name = "Windowsill fig";
  const entries = async () =>
    (
      await db.query("SELECT id,nickname,hero_photo_id FROM plants WHERE user_id=$1 AND nickname=ANY($2)", [
        owner,
        [name, "Kitchen fig"],
      ])
    ).rows;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/plants?q=fig");
    const open = page.getByRole("link", { name: "Add plant", exact: true });
    await open.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Add a plant" });
    const field = sheet.getByRole("textbox", { name: "Plant name" });
    await expect(field).toBeFocused();
    await expect(page).toHaveURL(/plants\/new$/);
    await evidence(page, info, "add-sheet");
    await page.setViewportSize({ width: 320, height: 720 });
    const firstDate = sheet.getByLabel("First reminder");
    const interval = sheet.getByRole("spinbutton", { name: "Every (days)" });
    await expect(firstDate).toBeInViewport({ ratio: 1 });
    await expect(interval).toBeInViewport({ ratio: 1 });
    expect(await firstDate.evaluate((input) => input.scrollWidth <= input.clientWidth + 1)).toBe(true);
    for (const action of ["Cancel", "Add plant"]) {
      const target = sheet.getByRole("button", { name: action, exact: true });
      await expect(target).toBeInViewport({ ratio: 1 });
      await expect
        .poll(() =>
          target.evaluate((button) => {
            const rect = button.getBoundingClientRect();
            return button.contains(
              document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
            );
          }),
        )
        .toBe(true);
    }
    const originalDay = await firstDate.inputValue();
    await firstDate.fill("2032-02-29");
    await expect(firstDate).toHaveValue("2032-02-29");
    await firstDate.fill(originalDay);
    await evidence(page, info, "add-sheet-320");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/plants\?q=fig$/);
    await expect(open).toBeFocused();
    await open.tap();
    await field.fill(name);
    await page.keyboard.press("Escape");
    const discard = page.getByRole("dialog", { name: "Discard this plant?" });
    await expect(discard.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue(name);
    expect(await entries()).toHaveLength(0);
    await sheet.getByLabel("First reminder").fill("2032-02-29");
    await sheet.getByRole("spinbutton").fill("9");
    await dropSaveResponse(page, "/plants/new");
    await field.press("Enter");
    await expect(sheet.getByRole("alert")).toContainText("confirm the save");
    const first = await entries();
    expect(first).toHaveLength(1);
    const id = first[0].id;
    fixture.ids.push(id);
    await expect(field).toHaveValue(name);
    await interval.fill("12");
    await sheet.getByRole("button", { name: "Add plant" }).click();
    await expect(sheet.getByRole("alert")).toContainText("already saved");
    await expect(interval).toHaveValue("12");
    expect(await entries()).toHaveLength(1);
    await interval.fill("9");
    await sheet.getByRole("button", { name: "Add plant" }).click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    expect(await entries()).toHaveLength(1);
    expect(
      (await db.query("SELECT task_type,interval_days,next_due_at FROM schedules WHERE plant_id=$1", [id]))
        .rows,
    ).toEqual([{ task_type: "water", interval_days: 9, next_due_at: String(Date.UTC(2032, 1, 29, 12)) }]);
    const edit = page.getByRole("link", { name: "Edit", exact: true });
    await edit.click();
    const editor = page.getByRole("dialog", { name: "Edit plant" });
    await expect(editor.getByRole("textbox", { name: "Plant name", exact: true })).toBeFocused();
    await evidence(page, info, "edit-sheet");
    await editor.getByRole("textbox", { name: "Plant name", exact: true }).fill("Kitchen fig");
    await editor.getByRole("button", { name: "Add photo" }).click();
    await pick(page, "Pick from library", await image());
    await expect(editor.getByRole("img", { name: "New cover preview" })).toBeVisible();
    await dropSaveResponse(page, "/plants/" + id + "/edit");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(editor.getByRole("alert")).toContainText("retry");
    await expect(editor.getByRole("img", { name: "New cover preview" })).toBeVisible();
    const edited = editor.getByRole("textbox", { name: "Plant name", exact: true });
    await edited.fill("Newer draft");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(editor.getByRole("alert")).toContainText("already saved");
    await expect(edited).toHaveValue("Newer draft");
    expect((await entries())[0].nickname).toBe("Kitchen fig");
    await edited.fill("Kitchen fig");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp("/plants/" + id + "$"));
    await expect(page.getByRole("heading", { name: "Kitchen fig", level: 1, exact: true })).toBeVisible();
    await expect(edit).toBeFocused();
    const uploaded = (await db.query("SELECT id FROM photos WHERE plant_id=$1", [id])).rows;
    expect(uploaded).toHaveLength(1);
    expect((await entries())[0].hero_photo_id).toBe(uploaded[0].id);
    await page.getByRole("button", { name: "Enlarge photo" }).press("Enter");
    await expect(page.getByRole("dialog", { name: "Kitchen fig" }).getByRole("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Enlarge photo" })).toBeFocused();
  } finally {
    const rows = await entries();
    fixture.ids.push(...rows.map((row) => row.id));
    await fixture.dispose();
  }
});
