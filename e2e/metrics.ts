import { expect, type Page, type TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Lab measurements only. No production script, network reporting, URLs, user
// input or tracing payloads are retained. Engines without an API report null.
type Metrics = {
  shifts: number | null;
  largestPaint: number | null;
  interactions: number[];
  acknowledged: number[];
  removed: number[];
};
type Measured = Window & { sprigMetrics?: Metrics };

export async function observeCare(page: Page, info: TestInfo) {
  await page.addInitScript(() => {
    const data: Metrics = {
      shifts: null,
      largestPaint: null,
      interactions: [],
      acknowledged: [],
      removed: [],
    };
    (window as Measured).sprigMetrics = data;
    const supported = PerformanceObserver.supportedEntryTypes;
    if (supported.includes("layout-shift")) {
      data.shifts = 0;
      let start = 0,
        last = 0,
        score = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
          if (shift.hadRecentInput) continue;
          if (shift.startTime - last >= 1000 || shift.startTime - start >= 5000) {
            score = 0;
            start = shift.startTime;
          }
          last = shift.startTime;
          score += shift.value;
          data.shifts = Math.max(data.shifts ?? 0, score);
        }
      }).observe({ type: "layout-shift", buffered: true });
    }
    if (supported.includes("largest-contentful-paint")) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) data.largestPaint = entry.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
    }
    if (supported.includes("event")) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (["click", "keydown"].includes(entry.name)) data.interactions.push(entry.duration);
        }
      }).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    }
    const measured = new WeakSet<Element>();
    document.addEventListener(
      "click",
      (event) => {
        const button = event.target instanceof Element ? event.target.closest("button[data-care]") : null;
        if (!button || measured.has(button)) return;
        measured.add(button);
        const start = performance.now();
        let acknowledged = false;
        const observer = new MutationObserver(() => {
          if (!acknowledged && button.getAttribute("aria-busy") === "true") {
            data.acknowledged.push(performance.now() - start);
            acknowledged = true;
          }
          if (!button.isConnected) {
            data.removed.push(performance.now() - start);
            observer.disconnect();
          }
        });
        observer.observe(document, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["aria-busy"],
        });
      },
      true,
    );
  });

  const dir = process.env.SPRIG_EVIDENCE_DIR;
  const cdp = dir && info.project.name === "chromium" ? await page.context().newCDPSession(page) : null;
  const durations: Record<string, number> = {};
  if (cdp) {
    cdp.on("Tracing.dataCollected", ({ value }) => {
      for (const { name, dur } of value)
        if (["Layout", "Paint", "UpdateLayoutTree"].includes(name) && typeof dur === "number")
          durations[name] = (durations[name] ?? 0) + dur / 1000;
    });
    await cdp.send("Tracing.start", { categories: "devtools.timeline", transferMode: "ReportEvents" });
  }
  return async () => {
    if (cdp) {
      const ended = new Promise<void>((resolve) => cdp.once("Tracing.tracingComplete", () => resolve()));
      await cdp.send("Tracing.end");
      await ended;
      await cdp.detach();
    }
    const summary = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const scripts = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter(
        (r) => r.initiatorType === "script",
      );
      return {
        ...(window as Measured).sprigMetrics,
        ttfb: nav.responseStart,
        firstPaint: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
        scripts: scripts.length,
        scriptBytes: scripts.reduce((total, r) => total + r.transferSize, 0),
      };
    });
    if (dir)
      await writeFile(
        join(dir, info.project.name + "-care-metrics.json"),
        JSON.stringify({ ...summary, durations }, null, 2),
      );
    expect(summary.removed).toHaveLength(10);
    expect(summary.acknowledged).toHaveLength(10);
  };
}
