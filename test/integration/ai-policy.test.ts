import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { user } from "@/db/auth-schema";
import { settings, plants, providerCredentials } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { POST } from "@/app/plants/[id]/chat/route";
import { measureRoomLight } from "@/lib/actions/light";
import { getCareGuide } from "@/lib/actions/guides";
import { getRecommendations } from "@/lib/actions/recommend";
import { analyzePlantImage, suggestPlantNicknames } from "@/lib/actions/identify";
import { diagnosePlantHealth } from "@/lib/actions/diagnose";
import { quickScanHealth } from "@/lib/actions/quickadd";
import { optimizePlantSchedule } from "@/lib/actions/optimize";
import { encrypt } from "@/lib/ai/crypto";
import { aiAvailability } from "@/lib/ai/availability";

const owner = crypto.randomUUID(),
  id = crypto.randomUUID();
const { model, prepare } = vi.hoisted(() => ({
  model: vi.fn(async () => {
    throw new Error("sensitive internal provider detail");
  }),
  prepare: vi.fn(async () => ({ base64: "", mimeType: "image/webp" })),
}));
vi.mock("@/lib/tenant", () => ({ requireUserId: async () => owner, getOptionalUserId: async () => owner }));
vi.mock("@/lib/ai/callSites", () => ({
  chatAboutPlant: model,
  diagnosePlant: model,
  estimateLight: model,
  generateCareGuide: model,
  identifyPlant: model,
  recommendPlants: model,
  suggestNicknames: model,
  optimizeSchedule: model,
}));
vi.mock("@/lib/images", () => ({ downscaleForVision: prepare, visionUpload: prepare }));
vi.mock("@/lib/ai/plantPhotos", () => ({ getPlantPhotoDataUrls: prepare }));
vi.mock("@/lib/ai/context", () => ({ buildPlantContext: prepare }));

const chat = (messages: unknown = [{ role: "user", content: "Care tips?" }]) =>
  POST(
    new Request("http://127.0.0.1/plants/" + id + "/chat", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: JSON.stringify({ messages }),
    }),
    { params: Promise.resolve({ id }) },
  );

describe.runIf(process.env.TEST_DATABASE_URL)("AI permission before other work", () => {
  beforeAll(async () => {
    await db.insert(user).values({ id: owner, name: "Garden", email: owner + "@example.test" });
    await db.insert(plants).values({ id, userId: owner, nickname: "Fern" });
    await db.insert(settings).values({ id: owner, userId: owner, aiEnabled: false });
  });
  afterAll(async () => {
    await db.delete(user).where(eq(user.id, owner));
  });
  it("blocks every AI action including chat before context, photos or provider calls", async () => {
    const form = new FormData();
    form.set("plantId", id);
    form.set("file", new File(["x"], "test.png", { type: "image/png" }));
    for (const result of await Promise.all([
      measureRoomLight(form),
      getCareGuide(id, "water"),
      getRecommendations(),
      analyzePlantImage(form),
      suggestPlantNicknames({}),
      diagnosePlantHealth(form),
      quickScanHealth({ file: form.get("file") as File }),
      optimizePlantSchedule(id),
    ])) {
      expect(result.ok).toBe(false);
    }
    expect((await chat()).status).toBe(403);
    expect(prepare).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });
  it("distinguishes missing credentials, invalid input and service failures", async () => {
    vi.clearAllMocks();
    await db.update(settings).set({ aiEnabled: true }).where(eq(settings.userId, owner));
    await db
      .insert(providerCredentials)
      .values({ userId: owner, label: "Missing key", provider: "openai", enabled: true });
    const key = encrypt(crypto.randomUUID());
    const custom = {
      userId: owner,
      provider: "openai-compatible" as const,
      enabled: true,
      apiKeyCiphertext: key.ciphertext,
      apiKeyIv: key.iv,
      apiKeyTag: key.tag,
    };
    await db.insert(providerCredentials).values([
      { ...custom, label: "Missing model", baseUrl: "https://192.0.2.1" },
      { ...custom, label: "Missing endpoint", defaultModel: "fixture" },
      {
        ...custom,
        label: "Empty key",
        baseUrl: "https://192.0.2.1",
        defaultModel: "fixture",
        apiKeyCiphertext: "",
      },
      { ...custom, label: "Invalid URL", baseUrl: "not a URL", defaultModel: "fixture" },
    ]);
    expect(await aiAvailability(owner)).toBe("unconfigured");
    expect((await chat()).status).toBe(503);
    expect(prepare).not.toHaveBeenCalled();
    await db
      .insert(providerCredentials)
      .values({ userId: owner, label: "Test", provider: "ollama-local", enabled: true });
    expect(await aiAvailability(owner)).toBe("ready");
    for (const message of [
      null,
      { role: "system", content: "x" },
      { role: "user", content: [{ type: "image", image: "x" }] },
    ]) {
      expect((await chat([message])).status).toBe(400);
    }
    expect(model).not.toHaveBeenCalled();
    const result = await getRecommendations();
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("sensitive internal");
    expect(model).toHaveBeenCalledOnce();
    const form = new FormData();
    form.set("file", new File(["x"], "test.png", { type: "image/png" }));
    model.mockRejectedValueOnce(new DOMException("Private diagnostic", "TimeoutError"));
    expect(await analyzePlantImage(form)).toEqual({
      ok: false, error: "Identification timed out. Retry or enter details manually.",
    });
    expect(await analyzePlantImage(form)).toEqual({
      ok: false, error: expect.stringMatching(/^Identification failed.*manually/),
    });
    for (const [statusCode, reason] of [
      [400, /rejected the request/], [422, /process the request/],
      [401, /API key/], [404, /model or endpoint/], [413, /too large/],
      [415, /image format/], [429, /limit/], [503, /unavailable/],
    ] as const) {
      model.mockRejectedValueOnce(Object.assign(new Error("private upstream detail"), { statusCode }));
      const failed = await analyzePlantImage(form);
      expect(failed).toEqual({ ok: false, error: expect.stringMatching(reason) });
      expect(JSON.stringify(failed)).not.toMatch(/private upstream|vision model/);
    }
    model.mockRejectedValueOnce(Object.assign(new Error("This model does not support image format ABC"), {
      statusCode: 400,
    }));
    expect(await analyzePlantImage(form)).toEqual({
      ok: false, error: expect.stringMatching(/rejected the request/),
    });
    model.mockRejectedValueOnce(Object.assign(new Error("Bad Request"), {
      statusCode: 400,
      responseBody: JSON.stringify({ error: "private-model does not support images" }),
    }));
    const rejected = await analyzePlantImage(form);
    expect(rejected).toEqual({ ok: false, error: expect.stringMatching(/does not accept photos.*vision model/) });
    expect(JSON.stringify(rejected)).not.toContain("private-model");
  });
});
