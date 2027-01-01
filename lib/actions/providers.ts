"use server";
import { revalidatePath } from "next/cache";
import { and, asc, eq, isNull, or, type SQL, inArray } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import {
  providerCredentials,
  providerRouting,
  callSites,
  type CallSite,
  type ProviderCredential,
  type ProviderType,
} from "@/db/schema";
import { z } from "zod";
import { user } from "@/db/auth-schema";
import { err, ok } from "@/lib/result";
import { aiEnabled, routeOverride } from "@/lib/ai/availability";
import { prepareProvider, type ProviderInput } from "@/lib/provider-input";
import { decodeApiKey } from "@/lib/ai/providers";
import { testCredential } from "@/lib/ai/callSites";
import { isAdmin, requireUserId } from "@/lib/tenant";

// Credentials a user may USE (their own + the shared operator pool seeded with
// null userId). Used for testing a credential.
function usableCreds(me: string): SQL {
  return or(eq(providerCredentials.userId, me), isNull(providerCredentials.userId))!;
}

// Credentials a user may MANAGE (list / edit / delete). An admin (the install
// owner) also manages the shared null-user pool; a regular multi-user account
// manages only its own. The caller resolves `admin` via isAdmin().
function manageableCreds(me: string, admin: boolean): SQL {
  return admin ? usableCreds(me) : eq(providerCredentials.userId, me);
}

function refresh() {
  revalidatePath("/settings/providers");
  revalidatePath("/settings");
  revalidatePath("/plants", "layout");
}

export async function listProviders() {
  const me = await requireUserId();
  const admin = await isAdmin(me);
  const p = providerCredentials;
  return unscopedDb
    .select({
      id: p.id,
      userId: p.userId,
      provider: p.provider,
      label: p.label,
      baseUrl: p.baseUrl,
      apiKeyTail: p.apiKeyTail,
      defaultModel: p.defaultModel,
      visionModel: p.visionModel,
      enabled: p.enabled,
      lastUsedAt: p.lastUsedAt,
    })
    .from(p)
    .where(manageableCreds(me, admin))
    .orderBy(asc(p.createdAt));
}

export async function createProvider(input: ProviderInput) {
  const me = await requireUserId();
  const values = await prepareProvider(input);
  if (!values.ok) return values;
  const [saved] = await unscopedDb
    .insert(providerCredentials)
    .values({ ...values.data, userId: me })
    .onConflictDoNothing()
    .returning({ id: providerCredentials.id, userId: providerCredentials.userId });
  if (!saved) return err("Choose a different provider label.");
  refresh();
  return ok(saved);
}

async function getManaged(me: string, id: string) {
  const [existing] = await unscopedDb
    .select()
    .from(providerCredentials)
    .where(and(eq(providerCredentials.id, id), manageableCreds(me, await isAdmin(me))));
  return existing;
}

export async function updateProvider(id: string, patch: Partial<ProviderInput & { enabled: boolean }>) {
  const me = await requireUserId();
  const existing = await getManaged(me, id);
  if (!existing) return err("Provider not found.");
  const changes: Partial<ProviderCredential> = { updatedAt: Date.now() };
  if (typeof patch.enabled === "boolean") changes.enabled = patch.enabled;
  if (Object.keys(patch).some((k) => k !== "enabled")) {
    const values = await prepareProvider(
      {
        provider: patch.provider ?? existing.provider,
        label: patch.label ?? existing.label,
        apiKey: patch.apiKey,
        baseUrl: patch.baseUrl ?? existing.baseUrl ?? undefined,
        defaultModel: patch.defaultModel ?? existing.defaultModel ?? undefined,
        visionModel: patch.visionModel ?? existing.visionModel ?? undefined,
      },
      existing,
    );
    if (!values.ok) return values;
    Object.assign(changes, values.data);
  }
  try {
    const [row] = await unscopedDb
      .update(providerCredentials)
      .set(changes)
      .where(
        and(
          eq(providerCredentials.id, id),
          eq(providerCredentials.updatedAt, existing.updatedAt),
          manageableCreds(me, await isAdmin(me)),
        ),
      )
      .returning({ id: providerCredentials.id });
    if (!row) return err("Provider changed. Refresh before saving again.");
  } catch (error) {
    if ((error as { cause?: { code?: string } })?.cause?.code === "23505")
      return err("Choose a different provider label.");
    throw error;
  }
  refresh();
  return ok(null);
}

export async function deleteProvider(id: string) {
  const me = await requireUserId();
  const [row] = await unscopedDb
    .delete(providerCredentials)
    .where(and(eq(providerCredentials.id, id), manageableCreds(me, await isAdmin(me))))
    .returning({ id: providerCredentials.id });
  if (!row) return err("Provider not found.");
  refresh();
  return ok(null);
}

export async function listRouting() {
  const me = await requireUserId();
  // Effective routing: the caller's own rows where they have customized a call
  // site, otherwise the shared (null-user) defaults seeded at boot.
  const rows = await unscopedDb
    .select({
      id: providerRouting.id,
      userId: providerRouting.userId,
      callSite: providerRouting.callSite,
      position: providerRouting.position,
      credentialId: providerRouting.credentialId,
      model: providerRouting.model,
      textDefault: providerCredentials.defaultModel,
      streaming: providerRouting.streaming,
    })
    .from(providerRouting)
    .innerJoin(providerCredentials, eq(providerCredentials.id, providerRouting.credentialId))
    .where(
      and(
        usableCreds(me),
        or(
          eq(providerRouting.userId, me),
          and(isNull(providerRouting.userId), isNull(providerCredentials.userId)),
        ),
      ),
    )
    .orderBy(asc(providerRouting.callSite), asc(providerRouting.position));
  const customized = new Set(rows.filter((r) => r.userId === me).map((r) => r.callSite));
  return rows
    .filter((r) => (r.userId === me ? true : !customized.has(r.callSite)))
    .map(({ userId, textDefault, ...row }) => ({
      ...row,
      model: routeOverride(userId, row.position, row.model, textDefault),
    }));
}

const route = z.strictObject({
  callSite: z.enum(callSites),
  entries: z
    .array(
      z.strictObject({
        credentialId: z.string().min(1),
        model: z.string().trim().max(200).nullish(),
        streaming: z.boolean().optional(),
      }),
    )
    .max(20),
});
export async function setRouting(opts: {
  callSite: CallSite;
  entries: { credentialId: string; model?: string | null; streaming?: boolean }[];
}) {
  const me = await requireUserId();
  const parsed = route.safeParse(opts);
  if (!parsed.success) return err("Choose a supported feature and provider.");
  const { callSite, entries } = parsed.data;
  const ids = entries.map((r) => r.credentialId);
  if (new Set(ids).size !== ids.length) return err("Use each provider once in a fallback list.");
  const result = await unscopedDb.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, me)).for("update");
    if (ids.length) {
      const usable = await tx
        .select({ id: providerCredentials.id })
        .from(providerCredentials)
        .where(and(usableCreds(me), inArray(providerCredentials.id, ids)))
        .for("share");
      if (usable.length !== ids.length)
        return err("A provider is no longer available. Refresh and try again.");
    }
    await tx
      .delete(providerRouting)
      .where(and(eq(providerRouting.callSite, callSite), eq(providerRouting.userId, me)));
    if (ids.length)
      await tx.insert(providerRouting).values(
        entries.map((e, position) => ({
          userId: me,
          callSite,
          position,
          credentialId: e.credentialId,
          model: e.model || null,
          streaming: e.streaming ?? true,
        })),
      );
    return ok(null);
  });
  refresh();
  return result;
}

async function probe(cred: ProviderCredential) {
  const result = await testCredential(cred);
  return result.ok ? ok({ message: result.message, model: result.model }) : err(result.message);
}

export async function testProviderById(id: string) {
  const me = await requireUserId();
  if (!(await aiEnabled(me))) return err("AI tools are turned off.");
  const [cred] = await unscopedDb
    .select()
    .from(providerCredentials)
    .where(and(eq(providerCredentials.id, id), usableCreds(me)));
  if (!cred) return err("Provider not found.");
  return probe(cred);
}

type TestInput = {
  provider: ProviderType;
  credentialId?: string;
  baseUrl?: string;
  apiKey?: string;
  defaultModel?: string;
};
async function temporary(input: TestInput, discover = false) {
  const me = await requireUserId();
  if (!(await aiEnabled(me))) return err("AI tools are turned off.");
  const existing = input.credentialId ? await getManaged(me, input.credentialId) : undefined;
  if (input.credentialId && !existing) return err("Provider not found.");
  const prepared = await prepareProvider(
    {
      provider: input.provider,
      label: "Test",
      apiKey: input.apiKey,
      baseUrl: input.baseUrl ?? existing?.baseUrl ?? undefined,
      defaultModel: input.defaultModel ?? existing?.defaultModel ?? undefined,
    },
    existing,
    discover,
  );
  if (!prepared.ok) return prepared;
  return ok({
    ...prepared.data,
    id: "ephemeral",
    userId: me,
    enabled: true,
    lastUsedAt: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  } satisfies ProviderCredential);
}

export async function testProviderInputs(input: TestInput) {
  const credential = await temporary(input);
  if (!credential.ok) return credential;
  return probe(credential.data);
}

/* ---------------------------------------------------------------------------
 * Model discovery — list the models a provider offers so the add/edit form can
 * present a dropdown instead of error-prone free text.
 * -------------------------------------------------------------------------*/

// Build the list-models request (URL + headers) for each provider family.
function modelsEndpoint(
  provider: ProviderType,
  baseUrl: string,
  apiKey: string,
): { url: string; headers: Record<string, string> } {
  const b = baseUrl.replace(/\/+$/, "");
  switch (provider) {
    case "ollama-cloud":
    case "ollama-local": {
      const headers: Record<string, string> = {};
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      return { url: `${b}/tags`, headers };
    }
    case "openai":
    case "openai-compatible":
      return {
        url: `${b}/models`,
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      };
    case "anthropic":
      return {
        url: `${b}/v1/models`,
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      };
    case "google":
      return {
        url: `${b}/v1beta/models?pageSize=200`,
        headers: { "x-goog-api-key": apiKey },
      };
  }
}

// Extract a flat list of model ids from each provider's response shape.
function parseModels(provider: ProviderType, json: unknown): string[] {
  const j = json as Record<string, unknown>;
  const pick = (rows: unknown, key: string): string[] =>
    Array.isArray(rows)
      ? rows
          .map((r) => (r as Record<string, unknown>)?.[key])
          .filter((v): v is string => typeof v === "string")
      : [];
  switch (provider) {
    case "ollama-cloud":
    case "ollama-local":
      return pick(j.models, "name");
    case "openai":
    case "openai-compatible":
      return pick(j.data, "id");
    case "anthropic":
      return pick(j.data, "id");
    case "google": {
      // The same catalog contains embedding-only models that cannot answer
      // Sprig's generateContent requests.
      const generation = Array.isArray(j.models)
        ? j.models.filter((item) => {
            const methods = item?.supportedGenerationMethods;
            return !Array.isArray(methods) || methods.includes("generateContent");
          })
        : [];
      return pick(generation, "name").map((n) => n.replace(/^models\//, ""));
    }
  }
}

/**
 * Fetch the available models for a provider. Resolves the base URL + key from
 * the typed inputs, falling back to an existing credential's stored values
 * (so it works in the edit sheet without re-entering the key). Runs the same
 * SSRF validation as the AI calls and never follows redirects.
 */
export async function listProviderModels(input: TestInput, signal?: AbortSignal) {
  const result = await temporary(input, true);
  if (!result.ok) return result;
  const cred = result.data;
  try {
    const key = decodeApiKey(cred) ?? "";
    const { url, headers } = modelsEndpoint(cred.provider, cred.baseUrl, key);
    const res = await fetch(url, {
      headers,
      redirect: "manual",
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
    });
    if (!res.ok) return err("Could not list models. Check the URL and key, or type a model.");
    const payload = await res.json();
    const models = parseModels(cred.provider, payload)
      .map((id) => id.trim())
      // The endpoint may be a custom gateway. Keep a reflected saved key
      // out of the server response and the browser.
      .filter((id) => id && id.length <= 200 && (!key || !id.includes(key)))
      .sort();
    if (!models.length) return err("No models found. Type a model instead.");
    const names = [...new Set(models)];
    // Some self-hosted servers omit capabilities. Preserve those and typed
    // IDs. Only hide an explicitly text-only model from the photo picker.
    if (cred.provider === "ollama-local" || cred.provider === "ollama-cloud") {
      const textOnly = new Set<string>();
      for (const row of payload.models) {
        const caps = row?.capabilities;
        if (
          typeof row?.name === "string" &&
          Array.isArray(caps) &&
          caps.includes("completion") &&
          !caps.includes("vision")
        )
          textOnly.add(row.name.trim());
      }
      const excluded = names.filter((model) => textOnly.has(model));
      if (excluded.length) return { ok: true as const, data: names, textOnly: excluded };
    }
    return ok(names);
  } catch {
    return err("Model lookup failed. Retry or type a model.");
  }
}
