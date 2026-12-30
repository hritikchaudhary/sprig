import { expect, test } from "@playwright/test";
import { evidence, fixtureGarden } from "./garden";

test("the first click on the chat backdrop closes it and returns to the opener", async ({ page }) => {
  const fixture = await fixtureGarden(page, { ai: true });
  try {
    await page.goto("/plants/" + fixture.ids[0]);
    const opener = page.getByRole("button", { name: "Ask Sprig · Chat about Fern 1", exact: true });
    const dialog = page.getByRole("dialog");
    // Deliver a click in the first focus turn, before a document-level
    // outside-pointer listener can be installed on the next turn.
    await page.evaluate(() => {
      function dismiss(event: FocusEvent) {
        const field = event.target;
        if (!(field instanceof HTMLTextAreaElement) || !field.closest('[role="dialog"]')) return;
        document.removeEventListener("focusin", dismiss, true);
        queueMicrotask(() => {
          const veil = document.elementFromPoint(3, 3);
          if (!(veil instanceof HTMLElement) || !veil.classList.contains("dialog-veil")) return;
          const pointer = { bubbles: true, cancelable: true, pointerType: "mouse", clientX: 3, clientY: 3 };
          veil.dispatchEvent(new PointerEvent("pointerdown", pointer));
          veil.dispatchEvent(new PointerEvent("pointerup", pointer));
          veil.click();
          document.documentElement.dataset.chatBackdropClicked = "true";
        });
      }
      document.addEventListener("focusin", dismiss, true);
    });
    await opener.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-chat-backdrop-clicked", "true");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
    await page.mouse.click(3, 3, { button: "right" });
    await expect(dialog).toBeVisible();
    await page.touchscreen.tap(3, 3);
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  } finally {
    await fixture.dispose();
  }
});

test("chat scrolls on request, isolates drafts and never treats a partial stream as advice to apply", async ({
  page,
}, info) => {
  test.setTimeout(45000);
  const fixture = await fixtureGarden(page, { ai: true, count: 2 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  const transcript = page.getByRole("region", { name: "Conversation" });
  const review = button("Review schedule suggestions");
  const chat = button("Ask Sprig · Chat about Fern 1");
  try {
    await page.setViewportSize({ width: 320, height: 665 });
    await page.goto("/plants/" + fixture.ids[0]);
    await chat.press("Enter");
    await expect(input).toBeFocused();
    const disclosure = dialog.getByText(/up to three recent photos/);
    await expect(disclosure).toContainText("AI provider");
    await expect(disclosure).toBeInViewport({ ratio: 1 });
    await expect(input).toBeInViewport({ ratio: 1 });
    await input.fill("Long");
    await input.dispatchEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    await expect(input).toHaveValue("Long");
    await expect(button("Stop")).toHaveCount(0);
    await input.press("Enter");
    await expect(transcript.getByRole("listitem")).toHaveCount(24);
    await transcript.evaluate((element) => {
      element.scrollTop = 120;
    });
    await expect(button("Jump to latest")).toBeVisible();
    const offset = await transcript.evaluate((element) => element.scrollTop);
    await expect(dialog.getByText("Reply complete.")).toBeVisible();
    expect(
      Math.abs((await transcript.evaluate((element) => element.scrollTop)) - offset),
    ).toBeLessThanOrEqual(1);
    await evidence(page, info, "chat-long-320");
    await button("Jump to latest").press("Enter");
    await expect
      .poll(() =>
        transcript.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop),
      )
      .toBeLessThanOrEqual(2);
    await expect(review).toBeInViewport();
    await review.click();
    await expect(dialog.getByText("Soil still damp")).toBeVisible();
    await fixture.db.query("UPDATE schedules SET interval_days=12 WHERE plant_id=$1", [fixture.ids[0]]);
    await button("Apply selected").click();
    await expect(dialog.getByText(/changed.*refresh|changed.*review|changed.*again/i)).toBeVisible();
    expect(
      (await fixture.db.query("SELECT interval_days FROM schedules WHERE plant_id=$1", [fixture.ids[0]]))
        .rows,
    ).toEqual([{ interval_days: 12 }]);
    await button("Cancel").click();
    await expect(review).toBeFocused();
    await input.fill("Interrupt");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Interrupt");
    await input.press("Enter");
    await expect(transcript.getByText("Interrupt", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Incomplete reply")).toBeVisible();
    await expect(button("Retry reply")).toBeVisible();
    await expect(review).toHaveCount(0);
    await input.fill("Slow second turn");
    await input.press("Enter");
    await expect(button("Stop")).toBeVisible();
    await input.fill("Next question");
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(chat).toBeFocused();
    await chat.click();
    await expect(input).toHaveValue("Next question");
    await expect(button("Retry reply")).toBeVisible();
    await expect(review).toHaveCount(0);
    await page.mouse.click(3, 3);
    await expect(chat).toBeFocused();
    await page.getByRole("link", { name: "Garden", exact: true }).click();
    await page.getByRole("link", { name: /Fern 2/ }).click();
    await button("Ask Sprig · Chat about Fern 2").click();
    await expect(input).toHaveValue("");
    await expect(dialog.getByText("Incomplete reply")).toHaveCount(0);
  } finally {
    await fixture.dispose();
  }
});

test("chat returns a safe status if every provider fails before the first token", async ({ page }) => {
  const fixture = await fixtureGarden(page, { ai: true });
  const plant = fixture.ids[0];
  try {
    await page.goto("/plants/" + plant);
    const outcome = await page.evaluate(async (id) => {
      try {
        const response = await fetch("/plants/" + id + "/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messages: [{ role: "user", content: "Provider unavailable" }] }),
        });
        return {
          status: response.status,
          data: response.headers.get("content-type")?.startsWith("application/json")
            ? await response.json()
            : null,
        };
      } catch {
        return { status: 0, data: null };
      }
    }, plant);
    expect(outcome.status).toBe(503);
    expect(outcome.data).toEqual({
      ok: false,
      error: "The AI provider is unavailable. Retry later or continue manually.",
    });
    await page.getByRole("button", { name: "Ask Sprig · Chat about Fern 1" }).click();
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await input.fill("Provider unavailable");
    await input.press("Enter");
    const chat = page.getByRole("dialog");
    await expect(chat).toContainText("Could not get a reply.");
    await expect(chat).not.toContainText("Synthetic provider diagnostic");
    await expect(chat.getByRole("button", { name: "Retry reply" })).toBeVisible();
    await expect(chat.getByRole("button", { name: "Review schedule suggestions" })).toHaveCount(0);
    const entries = await fixture.db.query(
      "SELECT user_id,success,error_message FROM audit_log WHERE plant_id=$1 AND call_site='chatAboutPlant'",
      [plant],
    );
    expect(entries.rowCount).toBe(2);
    for (const row of entries.rows)
      expect(row).toEqual({
        user_id: fixture.owner,
        success: false,
        error_message: "Provider request failed",
      });
  } finally {
    await fixture.dispose();
  }
});

test("a truncated reply with an ordinary end-of-stream never unlocks schedule review", async ({ page }) => {
  const { ids, dispose } = await fixtureGarden(page, { ai: true });
  const path = "/plants/" + ids[0];
  try {
    await page.goto(path);
    await page.getByRole("button", { name: "Ask Sprig · Chat about Fern 1" }).click();
    await page.route(
      "**" + path + "/chat",
      (route) => {
        // Model or proxy closed cleanly without sending a finish event.
        const framed = route.request().headers().accept === "application/x-ndjson";
        const text = "Water every three days.";
        return route.fulfill({
          status: 200,
          contentType: framed ? "application/x-ndjson" : "text/plain",
          body: framed ? JSON.stringify({ text }) + "\n" : text,
        });
      },
      { times: 1 },
    );
    const chat = page.getByRole("dialog");
    const input = chat.getByRole("textbox", { name: "Message", exact: true });
    await input.fill("Review the soil.");
    await input.press("Enter");
    await expect(chat.getByText("Water every three days.")).toBeVisible();
    await expect(chat.getByText("Incomplete reply")).toBeVisible();
    await expect(chat.getByRole("button", { name: "Review schedule suggestions" })).toHaveCount(0);
    await chat.getByRole("button", { name: "Retry reply" }).click();
    await expect(chat.getByText("Reply complete.")).toBeVisible();
    await expect(chat.getByText("Water every three days.")).toHaveCount(0);
    await expect(chat.getByRole("button", { name: "Review schedule suggestions" })).toBeVisible();
  } finally {
    await dispose();
  }
});
