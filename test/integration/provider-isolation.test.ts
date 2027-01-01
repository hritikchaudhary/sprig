/**
 * Cross-tenant isolation for AI PROVIDER CREDENTIALS — the subsystem that used
 * to be globally unscoped (any account could read/edit/delete/use any other
 * account's encrypted keys). These assert the per-user scoping now in
 * lib/actions/providers.ts and lib/ai/callSites.ts holds.
 *
 * Model under test: a credential belongs to a user, or to the shared operator
 * pool (null userId). A user may USE their own + the shared pool, and MANAGE
 * their own (an admin also manages the shared pool). The acting user + admin
 * status are mocked here so we can act as A, B, or an admin at will.
 *
 * Connects to TEST_DATABASE_URL; skips when none.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { DB_URL } = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL ?? "";
  if (url) process.env.DATABASE_URL = url;
  return { DB_URL: url };
});
const HAS_DB = DB_URL.length > 0;
const suite = HAS_DB ? describe : describe.skip;
if (!HAS_DB) {
  console.log(
    "[provider-isolation] SKIPPED — set TEST_DATABASE_URL to " +
      "a Postgres test database to run the provider-credential isolation suite.",
  );
}

// Control the acting user + admin status per call.
let currentUserId = "";
let adminId = "__none__";
vi.mock("@/lib/tenant", () => ({
  requireUserId: vi.fn(async () => {
    if (!currentUserId) throw new Error("UNAUTHENTICATED");
    return currentUserId;
  }),
  isAdmin: vi.fn(async (uid: string) => uid === adminId),
  getOptionalUserId: vi.fn(async () => currentUserId || null),
  getCurrentUser: vi.fn(async () => (currentUserId ? { id: currentUserId } : null)),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { eq, inArray, like } from "drizzle-orm";
import * as schema from "@/db/schema";
import { user } from "@/db/auth-schema";
import {
  createProvider,
  deleteProvider,
  listProviders,
  listRouting,
  listProviderModels,
  setRouting,
  testProviderById,
  updateProvider,
} from "@/lib/actions/providers";
import { getRoutingChain } from "@/lib/ai/callSites";

const pool = new Pool({ connectionString: DB_URL });
const db = drizzle(pool, { schema });

const RUN = `prov-iso-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const USER_A = `${RUN}-A`;
const USER_B = `${RUN}-B`;

function actAs(id: string) {
  currentUserId = id;
}

async function seedUser(id: string) {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@example.test`, emailVerified: true })
    .onConflictDoNothing();
}

// Insert a credential directly — bypasses createProvider's SSRF/network checks
// so the test stays offline. userId null = the shared operator pool.
async function seedCred(opts: { userId: string | null; label: string }) {
  const [row] = await db
    .insert(schema.providerCredentials)
    .values({
      userId: opts.userId,
      provider: "ollama-local",
      label: opts.label,
      enabled: true,
      defaultModel: "llama3.2-vision",
    })
    .returning();
  return row!;
}

suite("provider credential isolation", () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: "./db/migrations" });
    await seedUser(USER_A);
    await seedUser(USER_B);
  });

  afterAll(async () => {
    // Deleting our credentials cascades to any routing that references them (FK
    // onDelete: cascade); deleting our users cascades their owned rows. Scope by
    // our RUN label prefix so we never touch other suites' data in a shared DB.
    await db.delete(schema.providerCredentials).where(like(schema.providerCredentials.label, `${RUN}%`));
    await db.delete(user).where(inArray(user.id, [USER_A, USER_B]));
    await pool.end();
  });

  beforeEach(() => {
    currentUserId = "";
    adminId = "__none__";
  });

  it("createProvider stamps the caller's userId", async () => {
    actAs(USER_A);
    const row = await createProvider({
      provider: "ollama-local",
      label: `${RUN}-A-created`,
    });
    expect(row).toMatchObject({ ok: true, data: { userId: USER_A } });
  });

  it("list: B never sees A's private credential; A does", async () => {
    const cA = await seedCred({ userId: USER_A, label: `${RUN}-A-priv` });

    actAs(USER_B);
    const bList = await listProviders();
    expect(bList.some((c) => c.id === cA.id)).toBe(false); // assertion

    actAs(USER_A);
    const aList = await listProviders();
    expect(aList.some((c) => c.id === cA.id)).toBe(true);
  });

  it("update / delete: B cannot mutate or remove A's credential", async () => {
    const cA = await seedCred({ userId: USER_A, label: `${RUN}-A-target` });

    actAs(USER_B);
    await updateProvider(cA.id, { label: "HACKED-by-B" });
    await deleteProvider(cA.id);

    const [row] = await db
      .select()
      .from(schema.providerCredentials)
      .where(eq(schema.providerCredentials.id, cA.id));
    expect(row?.label).toBe(`${RUN}-A-target`); // unchanged
    expect(row?.userId).toBe(USER_A); // survived B's delete
  });

  it("testProviderById: B gets 'Not found' for A's credential (no provider call)", async () => {
    const cA = await seedCred({ userId: USER_A, label: `${RUN}-A-test` });
    actAs(USER_B);
    const res = await testProviderById(cA.id);
    expect(res.ok).toBe(false);
    expect(res).toEqual({ ok: false, error: "Provider not found." }); // assertion — scoped out before any network call
  });

  it("skips incomplete credentials before a provider or fallback can be called", async () => {
    currentUserId = USER_A;
    const [missing] = await db
      .insert(schema.providerCredentials)
      .values({ userId: USER_A, label: RUN + "-missing", provider: "openai", enabled: true })
      .returning();
    const ready = await seedCred({ userId: USER_A, label: RUN + "-usable" });
    const fallback = await getRoutingChain("estimateLight");
    expect(fallback.map((r) => r.credential.id)).not.toContain(missing.id);
    await db.insert(schema.providerRouting).values([
      { userId: USER_A, callSite: "estimateLight", credentialId: missing.id, position: 0 },
      { userId: USER_A, callSite: "estimateLight", credentialId: ready.id, position: 1 },
    ]);
    const configured = await getRoutingChain("estimateLight");
    expect(configured.map((r) => r.credential.id)).toEqual([ready.id]);
  });

  it("getRoutingChain never resolves another tenant's private credential", async () => {
    const cA = await seedCred({ userId: USER_A, label: `${RUN}-A-key` });
    const cB = await seedCred({ userId: USER_B, label: `${RUN}-B-key` });
    const cShared = await seedCred({ userId: null, label: `${RUN}-shared-key` });

    actAs(USER_A);
    const aIds = (await getRoutingChain("identifyPlant")).map((e) => e.credential.id);
    expect(aIds).toContain(cA.id);
    expect(aIds).toContain(cShared.id); // shared pool usable by all
    expect(aIds).not.toContain(cB.id); // assertion — never B's key

    actAs(USER_B);
    const bIds = (await getRoutingChain("identifyPlant")).map((e) => e.credential.id);
    expect(bIds).toContain(cB.id);
    expect(bIds).toContain(cShared.id);
    expect(bIds).not.toContain(cA.id); // assertion — never A's key
  });

  it("setRouting: B cannot route a call site to A's private credential", async () => {
    const cA = await seedCred({ userId: USER_A, label: `${RUN}-A-route` });
    actAs(USER_B);
    await expect(
      setRouting({ callSite: "identifyPlant", entries: [{ credentialId: cA.id }] }),
    ).resolves.toMatchObject({ ok: false }); // assertion
  });

  it("admin can manage the shared (null-user) operator pool", async () => {
    const cShared = await seedCred({ userId: null, label: `${RUN}-shared-admin` });
    adminId = USER_A; // A is the install owner / admin

    actAs(USER_A);
    const aList = await listProviders();
    expect(aList.some((c) => c.id === cShared.id)).toBe(true); // admin sees shared pool

    // A non-admin (B) does not see the shared pool in their management list.
    adminId = USER_A;
    actAs(USER_B);
    const bList = await listProviders();
    expect(bList.some((c) => c.id === cShared.id)).toBe(false); // assertion
  });

  it("keeps encryption material server-side and binds blank key edits to the saved endpoint", async () => {
    actAs(USER_A);
    const result = await createProvider({
      provider: "ollama-local",
      label: RUN + "-masked",
      baseUrl: "http://127.0.0.1:11439/api",
      apiKey: crypto.randomUUID(),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error(result.error);
    const { id } = result.data;
    expect(result.data).not.toHaveProperty("apiKeyCiphertext");
    const list = await listProviders();
    const found = list.find((p) => p.id === id);
    expect(found).not.toHaveProperty("apiKeyCiphertext");
    expect(found).not.toHaveProperty("apiKeyIv");
    const read = async () =>
      (await db.select().from(schema.providerCredentials).where(eq(schema.providerCredentials.id, id)))[0];
    const before = await read();
    expect((await updateProvider(id, { label: RUN + "-renamed", apiKey: "" })).ok).toBe(true);
    expect((await read()).apiKeyCiphertext === before.apiKeyCiphertext).toBe(true);
    expect((await updateProvider(id, { baseUrl: "http://127.0.0.1:11440/api" })).ok).toBe(false);
    expect((await read()).baseUrl).toBe(before.baseUrl);
    const outbound = vi.spyOn(globalThis, "fetch");
    try {
      const models = await listProviderModels({
        provider: "ollama-local",
        credentialId: id,
        baseUrl: "http://127.0.0.1:11440/api",
      });
      expect(models.ok).toBe(false);
      expect(outbound).not.toHaveBeenCalled();
    } finally {
      outbound.mockRestore();
    }
  });
  it("lists actual provider model IDs using each protocol and never saves a discovery key", async () => {
    actAs(USER_A);
    const key = crypto.randomUUID();
    const before = await listProviders();
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
    try {
      const baseUrl = "https://192.0.2.1/api";
      for (const provider of schema.providerTypes) {
        const ollama = provider === "ollama-local" || provider === "ollama-cloud";
        const google = provider === "google";
        const claude = provider === "anthropic";
        const data = google
          ? {
              models: [
                { name: "models/fixture", supportedGenerationMethods: ["generateContent"] },
                { name: "models/embedding", supportedGenerationMethods: ["embedContent"] },
              ],
            }
          : ollama
            ? { models: [{ name: "fixture" }, { name: "fixture" }] }
            : { data: [{ id: "fixture" }, { id: "" }, { id: 5 }] };
        fetch.mockResolvedValueOnce(Response.json(data));
        const listing = await listProviderModels({
          provider,
          baseUrl,
          apiKey: provider === "ollama-local" ? undefined : key,
        });
        expect(listing).toEqual({ ok: true, data: ["fixture"] });
        const [url, init] = fetch.mock.calls.at(-1)!;
        const path = google
          ? "/v1beta/models?pageSize=200"
          : ollama
            ? "/tags"
            : claude
              ? "/v1/models"
              : "/models";
        expect(url === baseUrl + path).toBe(true);
        expect(init?.redirect).toBe("manual");
        expect(init?.cache).toBe("no-store");
        const headers = new Headers(init?.headers);
        const auth = headers.get(google ? "x-goog-api-key" : claude ? "x-api-key" : "authorization");
        expect(auth === (provider === "ollama-local" ? null : claude || google ? key : "Bearer " + key)).toBe(
          true,
        );
      }
      expect(fetch).toHaveBeenCalledTimes(schema.providerTypes.length);
      expect(await listProviders()).toEqual(before);
    } finally {
      fetch.mockRestore();
    }
  });
  it("separates text-only models while preserving unknown models and filtering reflected credentials", async () => {
    actAs(USER_A);
    const key = crypto.randomUUID();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({
          models: [
            { name: "fern", capabilities: ["vision", "completion"] },
            { name: "text", capabilities: ["completion"] },
            { name: "custom" },
            { name: key, capabilities: ["completion"] },
          ],
        }),
      );
    try {
      const result = await listProviderModels({
        provider: "ollama-cloud",
        baseUrl: "https://192.0.2.1/api",
        apiKey: key,
      });
      expect(result).toEqual({ ok: true, data: ["custom", "fern", "text"], textOnly: ["text"] });
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      fetch.mockRestore();
    }
  });

  it("does not disclose upstream failures, a reflected credential, or another user's saved key", async () => {
    const id = (await seedCred({ userId: USER_B, label: RUN + "-private-discovery" })).id;
    actAs(USER_A);
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
    const input = {
      provider: "openai-compatible" as const,
      baseUrl: "https://192.0.2.1/v1",
      apiKey: crypto.randomUUID(),
    };
    try {
      expect((await listProviderModels({ ...input, credentialId: id })).ok).toBe(false);
      expect(fetch).not.toHaveBeenCalled();
      for (const response of [
        new Response("private provider detail", { status: 503 }),
        Response.json({ data: [{ id: input.apiKey }] }),
        Response.json({ data: [] }),
      ]) {
        fetch.mockResolvedValueOnce(response);
        const result = await listProviderModels(input);
        expect(result.ok).toBe(false);
        expect(JSON.stringify(result).includes(input.apiKey)).toBe(false);
        expect(JSON.stringify(result)).not.toContain("private provider detail");
      }
    } finally {
      fetch.mockRestore();
    }
  });
  it("ignores old seeded text defaults but preserves a personal override with the same ID", async () => {
    actAs(USER_A);
    const shared = await seedCred({ label: RUN + "-legacy", userId: null });
    const callSite = "diagnosePlant";
    const route = { callSite, credentialId: shared.id, position: 0, model: shared.defaultModel } as const;
    await db.insert(schema.providerRouting).values(route);
    try {
      expect((await getRoutingChain(callSite))[0].model).toBeNull();
      expect((await listRouting()).find((row) => row.credentialId === shared.id)?.model).toBeNull();
      expect(
        (await setRouting({ callSite, entries: [{ credentialId: shared.id, model: shared.defaultModel }] }))
          .ok,
      ).toBe(true);
      expect((await getRoutingChain(callSite))[0].model).toBe(shared.defaultModel);
      expect((await listRouting()).find((row) => row.credentialId === shared.id)?.model).toBe(
        shared.defaultModel,
      );
    } finally {
      await db.delete(schema.providerCredentials).where(eq(schema.providerCredentials.id, shared.id));
    }
  });

  it("atomically replaces ordered routes and keeps the old routing on invalid edits", async () => {
    actAs(USER_A);
    const one = await seedCred({ userId: USER_A, label: RUN + "-one" });
    const two = await seedCred({ userId: USER_A, label: RUN + "-two" });
    const save = (ids: string[]) =>
      setRouting({ callSite: "identifyPlant", entries: ids.map((credentialId) => ({ credentialId })) });
    const order = async () =>
      (await listRouting()).filter((r) => r.callSite === "identifyPlant").map((r) => r.credentialId);
    expect((await save([one.id, two.id])).ok).toBe(true);
    expect((await save([one.id, one.id])).ok).toBe(false);
    expect(await order()).toEqual([one.id, two.id]);
    expect((await save([two.id, one.id])).ok).toBe(true);
    expect(await order()).toEqual([two.id, one.id]);
  });
});
