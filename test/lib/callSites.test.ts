import { beforeEach, describe, expect, it, vi } from "vitest";

/* ---------------------------------------------------------------------------
 * Mocks for the heavy import-time dependencies of lib/ai/callSites.
 *  - "@/lib/db": opens the pool at import; we control its query results.
 *  - "./providers": modelFor() builds real provider SDK clients; stub it.
 *  - "@/lib/ai/audit": recordAuditEntry writes to the DB; spy on it instead.
 * -------------------------------------------------------------------------*/

// vi.mock is hoisted above module-scope consts, so the spy must be created via
// vi.hoisted() to be available inside the (also-hoisted) factory.
const { recordAuditEntry } = vi.hoisted(() => ({ recordAuditEntry: vi.fn() }));
vi.mock("@/lib/ai/audit", () => ({ recordAuditEntry }));
vi.mock("ai", () => ({ generateText: vi.fn(), streamText: vi.fn() }));
import { generateText, streamText, type UserContent } from "ai";
import { modelFor } from "@/lib/ai/providers";
import { PROVIDER_CATALOG } from "@/lib/ai/catalog";

vi.mock("@/lib/ai/providers", () => ({
  modelFor: vi.fn(() => ({ __fakeModel: true })),
}));

// getRoutingChain now resolves the acting user to scope credentials; stub it so
// the unit test stays offline (the real requireUserId would query the DB).
vi.mock("@/lib/tenant", () => ({
  requireUserId: vi.fn(async () => "test-user"),
}));

// Routing rows returned by getRoutingChain's primary query. Each test sets
// this before invoking runWithFallback.
let routingRows: Array<{
  credential: { id: string; provider: string; defaultModel: string; visionModel?: string; enabled: boolean };
  model: string | null;
  streaming: boolean;
}> = [];

vi.mock("@/lib/db", () => {
  // Thenable chain for db.select()...orderBy() used by getRoutingChain.
  const selectChain = () => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "from", "innerJoin", "where", "orderBy"]) {
      chain[m] = vi.fn(() => chain);
    }
    (chain as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve(routingRows);
    return chain;
  };
  const updateChain = () => {
    const chain: Record<string, unknown> = {};
    for (const m of ["update", "set", "where"]) {
      chain[m] = vi.fn(() => chain);
    }
    chain.run = vi.fn();
    return chain;
  };
  return {
    unscopedDb: {
      select: vi.fn(() => selectChain()),
      update: vi.fn(() => updateChain()),
    },
  };
});

import {
  extractJson,
  stripThinkTags,
  runWithFallback,
  generateCareProfile,
  chatAboutPlant,
  optimizeSchedule,
} from "@/lib/ai/callSites";

it("uses direct API names for Ollama Cloud presets", () => {
  const cloud = PROVIDER_CATALOG["ollama-cloud"];
  expect([cloud.defaultModel, cloud.defaultVisionModel]).not.toContainEqual(expect.stringMatching(/:cloud$/));
});

function cred(id: string) {
  return {
    id,
    provider: "openai",
    apiKeyCiphertext: "fixture",
    apiKeyIv: "fixture",
    apiKeyTag: "fixture",
    defaultModel: "gpt-4o-mini",
    enabled: true,
  };
}

describe("stripThinkTags", () => {
  it("removes <think> blocks (case-insensitive) and trims", () => {
    const out = stripThinkTags('<THINK>reasoning here</THINK>  {"a":1}  ');
    expect(out).toBe('{"a":1}');
  });

  it("removes <thinking> blocks", () => {
    const out = stripThinkTags("<thinking>\nmulti\nline\n</thinking>result");
    expect(out).toBe("result");
  });

  it("strips multiple think blocks", () => {
    const out = stripThinkTags("<think>a</think>X<think>b</think>Y");
    expect(out).toBe("XY");
  });

  it("leaves text without think tags unchanged (aside from trim)", () => {
    expect(stripThinkTags("  plain text  ")).toBe("plain text");
  });
});

describe("extractJson", () => {
  it("extracts a fenced ```json block", () => {
    const text = 'Here is the answer:\n```json\n{"x": 1, "y": 2}\n```\nThanks!';
    expect(JSON.parse(extractJson(text))).toEqual({ x: 1, y: 2 });
  });

  it("extracts a generic ``` fenced block (no language tag)", () => {
    const text = '```\n{"ok": true}\n```';
    expect(JSON.parse(extractJson(text))).toEqual({ ok: true });
  });

  it("strips <think> tags before extracting", () => {
    const text = '<think>I will answer now</think>\n{"answer": 42}';
    expect(JSON.parse(extractJson(text))).toEqual({ answer: 42 });
  });

  it("handles leading and trailing prose around a bare object", () => {
    const text = 'Sure! Here you go: {"candidates": []} — hope that helps.';
    expect(JSON.parse(extractJson(text))).toEqual({ candidates: [] });
  });

  it("extracts a JSON array", () => {
    const text = "prose [1, 2, 3] trailing";
    expect(JSON.parse(extractJson(text))).toEqual([1, 2, 3]);
  });

  it("trims to the outermost braces (last close brace wins)", () => {
    const text = 'noise {"a": {"b": 1}} noise';
    expect(JSON.parse(extractJson(text))).toEqual({ a: { b: 1 } });
  });

  it("falls back to the stripped text when there is no brace/bracket", () => {
    expect(extractJson("no json here")).toBe("no json here");
  });
});

describe("runWithFallback", () => {
  beforeEach(() => {
    routingRows = [];
    vi.clearAllMocks();
  });

  it.each(["identifyPlant", "diagnosePlant", "estimateLight"] as const)(
    "uses each provider's vision model for %s and respects explicit overrides",
    async (site) => {
      const first = { ...cred("first"), visionModel: "photo-a" };
      const second = { ...cred("second"), visionModel: "photo-b" };
      routingRows = [
        { credential: first, model: "explicit", streaming: true },
        { credential: second, model: null, streaming: true },
      ];
      const exec = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ result: 1 });
      await runWithFallback(site, null, exec);
      expect(modelFor).toHaveBeenCalledWith(first, "explicit");
      expect(modelFor).toHaveBeenLastCalledWith(second, "photo-b");
      expect(recordAuditEntry.mock.calls.at(-1)?.[0].model).toBe("photo-b");
    },
  );

  const photo = "data:image/webp;base64,YWJj";
  it.each([
    ["plain text", "Hello", false],
    ["image part", [{ type: "image", image: photo }], true],
    ["photo data URL", [{ type: "file", mediaType: "image", data: photo }], true],
    ["WebP file", [{ type: "file", mediaType: "image/webp", data: photo }], true],
  ] satisfies [string, UserContent, boolean][])(
    "routes chat and schedule reviews according to attached photos (%s)",
    async (_, content, images) => {
      const credential = { ...cred("one"), visionModel: "vision" };
      routingRows = [{ credential, model: null, streaming: true }];
      const expected = images ? credential.visionModel : credential.defaultModel;
      vi.mocked(streamText).mockReturnValueOnce({
        textStream: (async function* () {
          yield "answer";
        })(),
        finishReason: Promise.resolve("stop"),
        usage: Promise.resolve({}),
      } as unknown as ReturnType<typeof streamText>);
      const chat = await chatAboutPlant({
        plantId: "fern",
        context: "plant",
        messages: [
          { role: "user", content },
          { role: "user", content: "How much light?" },
        ],
      });
      expect(await chat.toTextStreamResponse().text()).toBe("answer");
      expect(modelFor).toHaveBeenLastCalledWith(credential, expected);
      vi.mocked(generateText).mockResolvedValueOnce({
        text: '{"rationale":"Healthy","adjustments":[]}',
        usage: {},
      } as unknown as Awaited<ReturnType<typeof generateText>>);
      await optimizeSchedule({ plantId: "fern", context: "", imageDataUrls: images ? [photo] : [] });
      expect(modelFor).toHaveBeenLastCalledWith(credential, expected);
      await runWithFallback("suggestNicknames", null, async () => ({ result: [] }));
      expect(modelFor).toHaveBeenLastCalledWith(credential, credential.defaultModel);
    },
  );

  it("keeps legacy credentials without a separate vision model usable", async () => {
    const credential = cred("legacy");
    routingRows = [{ credential, model: null, streaming: true }];
    await runWithFallback("identifyPlant", null, async () => ({ result: [] }));
    expect(modelFor).toHaveBeenLastCalledWith(credential, credential.defaultModel);
  });

  it("short-circuits on the first successful provider", async () => {
    routingRows = [
      { credential: cred("c1"), model: "m1", streaming: true },
      { credential: cred("c2"), model: "m2", streaming: true },
    ];
    const exec = vi.fn(async () => ({ result: "ok-result" }));

    const out = await runWithFallback("identifyPlant", "plant-1", exec);

    expect(out).toBe("ok-result");
    // second provider never tried
    expect(exec).toHaveBeenCalledTimes(1);
    // one success audit entry recorded
    expect(recordAuditEntry).toHaveBeenCalledTimes(1);
    expect(recordAuditEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        callSite: "identifyPlant",
        credentialId: "c1",
        plantId: "plant-1",
        success: true,
      }),
    );
  });

  it("falls through to the next provider after a failure, then succeeds", async () => {
    routingRows = [
      { credential: cred("c1"), model: "m1", streaming: true },
      { credential: cred("c2"), model: "m2", streaming: true },
    ];
    const exec = vi
      .fn()
      .mockRejectedValueOnce(new Error("provider 1 down"))
      .mockResolvedValueOnce({ result: "from-second" });

    const out = await runWithFallback("diagnosePlant", null, exec);

    expect(out).toBe("from-second");
    expect(exec).toHaveBeenCalledTimes(2);
    // one failure audit + one success audit
    expect(recordAuditEntry).toHaveBeenCalledTimes(2);
    const calls = recordAuditEntry.mock.calls.map((c) => c[0]);
    expect(calls[0]).toMatchObject({ success: false, credentialId: "c1" });
    expect(calls[0].failure).toBe("unknown");
    expect(JSON.stringify(calls[0])).not.toContain("provider 1 down");
    expect(calls[1]).toMatchObject({ success: true, credentialId: "c2" });
  });

  it("throws the last error when the whole chain is exhausted", async () => {
    routingRows = [
      { credential: cred("c1"), model: "m1", streaming: true },
      { credential: cred("c2"), model: "m2", streaming: true },
    ];
    const exec = vi
      .fn()
      .mockRejectedValueOnce(new Error("first failure"))
      .mockRejectedValueOnce(new Error("last failure"));

    await expect(runWithFallback("estimateLight", null, exec)).rejects.toThrow("last failure");

    expect(exec).toHaveBeenCalledTimes(2);
    // a failure audit entry was recorded for every attempt
    expect(recordAuditEntry).toHaveBeenCalledTimes(2);
    for (const call of recordAuditEntry.mock.calls) {
      expect(call[0]).toMatchObject({ success: false });
    }
  });

  it("throws a configuration error when no providers are configured", async () => {
    routingRows = []; // empty chain, and fallback query also empty
    const exec = vi.fn();
    await expect(runWithFallback("identifyPlant", null, exec)).rejects.toThrow(/No AI provider configured/);
    expect(exec).not.toHaveBeenCalled();
    expect(recordAuditEntry).not.toHaveBeenCalled();
  });

  it("bounds automatic profile generation across fallbacks and aborts the active SDK call", async () => {
    routingRows = [
      { credential: cred("c1"), model: "first", streaming: true },
      { credential: cred("c2"), model: "second", streaming: true },
    ];
    const clock = new AbortController();
    const deadline = vi.spyOn(AbortSignal, "timeout").mockReturnValue(clock.signal);
    const provider = vi.mocked(generateText).mockImplementation(async (input) => {
      clock.abort();
      input.abortSignal?.throwIfAborted();
      throw new Error("SDK request had no deadline");
    });
    try {
      await expect(generateCareProfile({ canonicalName: "Sample" })).rejects.toMatchObject({
        name: "AbortError",
      });
      expect(deadline).toHaveBeenCalledWith(15000);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(provider).toHaveBeenCalledWith(
        expect.objectContaining({ abortSignal: clock.signal, maxRetries: 0 }),
      );
      expect(recordAuditEntry).toHaveBeenCalledTimes(1);
      expect(recordAuditEntry).toHaveBeenCalledWith(
        expect.objectContaining({ model: "first", success: false }),
      );
    } finally {
      deadline.mockRestore();
      provider.mockReset();
    }
  });

  it("skips disabled credentials in the routing chain", async () => {
    routingRows = [
      { credential: { ...cred("c1"), enabled: false }, model: "m1", streaming: true },
      { credential: cred("c2"), model: "m2", streaming: true },
    ];
    const exec = vi.fn(async () => ({ result: "second-only" }));

    const out = await runWithFallback("optimizeSchedule", "p9", exec);

    expect(out).toBe("second-only");
    expect(exec).toHaveBeenCalledTimes(1);
    expect(recordAuditEntry).toHaveBeenCalledWith(
      expect.objectContaining({ credentialId: "c2", success: true }),
    );
  });
});
