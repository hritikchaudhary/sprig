import "server-only";
import { and, eq, isNull, or } from "drizzle-orm";
import {
  providerCredentials as providers,
  providerTypes,
  settings,
  type ProviderCredential,
} from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";

export async function aiEnabled(userId: string) {
  const [row] = await db
    .select({ enabled: settings.aiEnabled })
    .from(settings)
    .where(eq(settings.userId, userId));
  return row?.enabled !== false;
}

// Structural checks only. Rendering the UI must not decrypt credentials or
// make DNS/network requests. The SDK path still validates the endpoint before use.
export function configuredProvider(row: ProviderCredential): boolean {
  if (!row.enabled || !providerTypes.includes(row.provider)) return false;
  const local = row.provider === "ollama-local";
  const custom = row.provider === "openai-compatible";
  if (custom && (!row.baseUrl?.trim() || !row.defaultModel?.trim())) return false;
  if (row.baseUrl != null) {
    let url: URL;
    try {
      url = new URL(row.baseUrl);
    } catch {
      return false;
    }
    if (
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      !(url.protocol === "https:" || (local && url.protocol === "http:"))
    )
      return false;
  }
  if (local && !row.apiKeyCiphertext && !row.apiKeyIv && !row.apiKeyTag) return true;
  return Boolean(row.apiKeyCiphertext?.trim() && row.apiKeyIv?.trim() && row.apiKeyTag?.trim());
}

export async function aiAvailability(userId: string) {
  if (!(await aiEnabled(userId))) return "disabled";
  const rows = await db
    .select()
    .from(providers)
    .where(and(eq(providers.enabled, true), or(eq(providers.userId, userId), isNull(providers.userId))));
  return rows.some(configuredProvider) ? "ready" : "unconfigured";
}
export async function aiBlockedReason(userId: string) {
  const state = await aiAvailability(userId);
  if (state === "disabled") return "AI tools are turned off in Settings.";
  if (state === "unconfigured") return "Add or enable an AI provider in Settings, or continue manually.";
  return null;
}
export const unavailable = "The AI provider is unavailable. Retry later or continue manually.";

// Early boot seeds copied the text default into shared first choices. A personal
// route is always explicit, even when it names the current text default.
export function routeOverride(
  owner: string | null, position: number, model: string | null, textDefault: string | null,
) {
  return owner === null && position === 0 && model === textDefault ? null : model;
}
