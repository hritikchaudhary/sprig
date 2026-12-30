import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { unscopedDb, type DB } from "@/lib/db";
import { providerCredentials, providerRouting, callSites, type ProviderCredential } from "@/db/schema";
import { encrypt, maskKey } from "@/lib/ai/crypto";
import { PROVIDER_CATALOG } from "@/lib/ai/providers";

type SeedConnection = Pick<DB, "select" | "insert">;

// Shared defaults have a null owner, so a per-user unique index cannot
// prevent simultaneous starts from inserting the same key and fallback rows.
export async function seedDefaultProviders() {
  await unscopedDb.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('sprig.provider-defaults', 0))`);
    await seedDefaultOllamaCloudIfEnv(tx);
    await seedDefaultRoutingIfMissing(tx);
  });
}

/**
 * Boot-time seed of the Ollama Cloud credential from env. Pure DB writes —
 * no revalidatePath, so safe to call from instrumentation.
 */
async function seedDefaultOllamaCloudIfEnv(db: SeedConnection): Promise<ProviderCredential | null> {
  const key = process.env.OLLAMA_API_KEY?.trim();
  if (!key) return null;

  const existing = await db
    .select()
    .from(providerCredentials)
    .where(and(eq(providerCredentials.provider, "ollama-cloud"), isNull(providerCredentials.userId)));
  if (existing.length > 0) return existing[0]!;

  const enc = encrypt(key);
  const meta = PROVIDER_CATALOG["ollama-cloud"];
  const [row] = await db
    .insert(providerCredentials)
    .values({
      provider: "ollama-cloud",
      label: "Ollama Cloud",
      baseUrl: meta.defaultBaseUrl ?? undefined,
      apiKeyCiphertext: enc.ciphertext,
      apiKeyIv: enc.iv,
      apiKeyTag: enc.tag,
      apiKeyTail: maskKey(key),
      defaultModel: meta.defaultModel,
      visionModel: meta.defaultVisionModel,
    })
    .returning();
  return row ?? null;
}

/**
 * Ensure every call site has at least one routing row. Adds missing ones,
 * leaves existing rows untouched so users who customized their routing don't
 * get clobbered. Runs on every boot via instrumentation.
 */
async function seedDefaultRoutingIfMissing(db: SeedConnection): Promise<void> {
  const [cred] = await db
    .select()
    .from(providerCredentials)
    .where(and(eq(providerCredentials.enabled, true), isNull(providerCredentials.userId)))
    .orderBy(asc(providerCredentials.createdAt))
    .limit(1);
  if (!cred) return;

  const existing = await db
    .select({ callSite: providerRouting.callSite })
    .from(providerRouting)
    .where(isNull(providerRouting.userId));
  const present = new Set(existing.map((r) => r.callSite));

  const missing = callSites.filter((cs) => !present.has(cs));
  if (missing.length === 0) return;

  await db.insert(providerRouting).values(
    missing.map((cs) => ({
      callSite: cs,
      position: 0,
      credentialId: cred.id,
      model: cred.defaultModel,
      streaming: true,
    })),
  );
}
