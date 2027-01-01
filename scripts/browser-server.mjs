// Loaded by Playwright only. All external fetches fail closed. The local
// provider below speaks the same JSON and streamed NDJSON as the real SDK.
import { createRequire } from "node:module";
// Replace the external module loaded by the actual standalone server before
// startup. The fixture never sends a push or uses an operator key.
const requireServer = createRequire(new URL("../.next/standalone/server.js", import.meta.url));
const webpush = requireServer("web-push");
webpush.sendNotification = async () => ({ statusCode: 201 });
if (process.env.AUTH_MODE === "single") {
  const pair = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = pair.publicKey;
  process.env.VAPID_PRIVATE_KEY = pair.privateKey;
}
const request = globalThis.fetch;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function modelResponse(content, done) {
  return {
    model: "fixture",
    created_at: new Date().toISOString(),
    done,
    message: { role: "assistant", content },
    ...(done ? { done_reason: "stop", prompt_eval_count: 2, eval_count: 4 } : {}),
  };
}
async function fixture(input, init) {
  const { messages, stream, model } = await new Request(input, init).json();
  const photos = messages.flatMap((message) => message.images ?? []);
  if (model === "fixture-text" && photos.length)
    return Response.json({ error: "Synthetic private diagnostic does not support images" }, { status: 400 });
  if (model === "fixture-limit") return Response.json({ error: "Synthetic private diagnostic" }, { status: 429 });
  if (model === "fixture-vision") {
    const jpeg = typeof photos[0] === "string" && Buffer.from(photos[0], "base64").subarray(0, 3).toString("hex") === "ffd8ff";
    if (!jpeg) return Response.json({ error: "Unsupported image format" }, { status: 415 });
  }
  if (model === "fixture-invalid") return Response.json(modelResponse("private invalid reply", true));
  if (model === "fixture-empty") return Response.json(modelResponse('{"candidates":[]}', true));
  if (!stream) {
    const prompt = messages[0]?.content ?? "";
    const task = String(messages.at(-1)?.content).match(/task "([^"]+)"/)?.[1];
    if (task === "repot") await pause(1100);
    const value = prompt.includes('"urgency"')
      ? {
          urgency: "low",
          summary: "Look under the newest leaf.",
          issues: [{ name: "Possible marks", evidence: "A pale spot", confidence: 0.45 }],
          actions: [{ step: "Inspect again", when: "Tomorrow" }],
        }
      : prompt.includes('"tips"') && task
        ? {
            title: "How to " + task,
            summary: "Review before starting",
            steps: [{ step: "Check the plant", detail: "Inspect the leaves" }],
            tips: ["Keep notes"],
          }
        : prompt.includes('"names"')
          ? {
              names: [
                { name: "Mint", rationale: "Green leaves" },
                { name: "River", rationale: "A short name" },
              ],
            }
          : prompt.includes("new_interval_days")
            ? {
                rationale: "Fixture review",
                adjustments: [
                  { task_type: "water", new_interval_days: 9, reason: "Soil still damp" },
                  { task_type: "mist", new_interval_days: 3, reason: "Dry air" },
                ],
              }
            : prompt.includes("suggested_plants")
              ? { level: "bright_indirect", rationale: "Diffuse light", suggested_plants: ["Fixture fern"] }
              : prompt.includes("candidates")
                ? {
                    candidates: [
                      {
                        canonical_name: "Fixture fern",
                        common_name: "Fern",
                        confidence: 0.42,
                        rationale: "Unclear leaf",
                      },
                    ],
                    notes: "Check the species.",
                  }
                : prompt.includes("recommendations")
                  ? {
                      recommendations:
                        model === "fixture-recommend"
                          ? [
                              {
                                canonical_name: "Aspidistra elatior",
                                common_name: "Aspidistra",
                                why: "Fits the low light.",
                              },
                            ]
                          : [],
                    }
                  : null;
    return Response.json(modelResponse(value ? JSON.stringify(value) : "ok", true));
  }
  const question = messages.at(-1)?.content;
  if (question === "Provider unavailable") {
    return new Response("Synthetic provider diagnostic", { status: 503 });
  }
  const slow = String(question).includes("Slow");
  const encoder = new TextEncoder();
  let cancelled = false;
  return new Response(
    new ReadableStream({
      async start(controller) {
        const send = (text, done = false) =>
          controller.enqueue(encoder.encode(JSON.stringify(modelResponse(text, done)) + "\n"));
        send("Check the soil. ");
        if (String(question).includes("Long")) {
          send(
            Array.from(
              { length: 24 },
              (_, i) => "\n\n" + (i + 1) + ". Inspect a leaf before deciding whether to water.",
            ).join(""),
          );
          await pause(1600);
        }
        if (String(question).includes("Interrupt")) {
          await pause(400);
          if (!cancelled) controller.error(new Error("Synthetic interruption"));
          return;
        }
        if (slow) await pause(2200);
        if (cancelled || init?.signal?.aborted) {
          if (!cancelled) controller.close();
          return;
        }
        send("Try watering every nine days.");
        send("", true);
        controller.close();
      },
      cancel() {
        cancelled = true;
      },
    }),
    { headers: { "Content-Type": "application/x-ndjson" } },
  );
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (
    url.origin === "https://api.open-meteo.com" &&
    url.searchParams.get("forecast_days") === "5" &&
    url.searchParams.get("latitude") === "1" &&
    url.searchParams.get("longitude") === "2"
  ) {
    return Response.json({
      daily: { temperature_2m_min: [5, null, -3, 6, 4], precipitation_sum: [0, 1.2, 2.8, 3, 0] },
    });
  }
  if (url.hostname === "geocoding-api.open-meteo.com") {
    const name = url.searchParams.get("name");
    if (name === "Slow") await pause(600);
    if (name === "Spr" || name === "Spring") {
      if (url.searchParams.get("count") === "1") return Response.json({ results: [] });
      return Response.json({
        results: [
          {
            name: "Springfield",
            admin1: "North",
            country: "Test",
            latitude: 1,
            longitude: 2,
          },
          {
            name: "Springfield",
            admin1: "South",
            country: "Test",
            latitude: 3,
            longitude: 4,
          },
          {
            name: "Springfield",
            admin1: "South",
            country: "Test",
            latitude: 3,
            longitude: 4,
          },
        ],
      });
    }
    if (name === "Nowhere") return Response.json({ results: [] });
    if (name === "Slow" || name === "Greenhouse")
      return Response.json({ results: [{ name, latitude: 1, longitude: 2, country: "Test" }] });
  }
  if (url.origin === "https://192.0.2.1" && url.pathname.endsWith("/models")) {
    if (!new Request(input, init).headers.get("authorization")) return new Response(null, { status: 401 });
    const slow = url.pathname === "/slow/models";
    if (slow) await pause(800);
    return Response.json({ data: [{ id: slow ? "outdated" : "fixture" }] });
  }
  if (url.origin === "http://127.0.0.1:11439") {
    if (url.pathname === "/api/chat") return fixture(input, init);
    if (url.pathname === "/api/tags") return Response.json({ models: [
      { name: "fixture" }, { name: "fixture-text", capabilities: ["completion"] },
      { name: "fixture-vision", capabilities: ["vision", "completion"] },
    ] });
  }
  if (url.origin !== process.env.BETTER_AUTH_URL) return new Response(null, { status: 503 });
  return request(input, init);
};
await import("../.next/standalone/server.js");
