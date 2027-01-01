import "server-only";
import { z } from "zod";
import { providerTypes, type ProviderCredential } from "@/db/schema";
import { encrypt, maskKey } from "@/lib/ai/crypto";
import { PROVIDER_CATALOG, validateProviderBaseUrl } from "@/lib/ai/providers";
import { err, ok } from "./result";

const fields = z.strictObject({
  provider: z.enum(providerTypes),
  label: z.string().trim().min(1).max(120),
  baseUrl: z.string().trim().max(2048).optional(),
  apiKey: z.string().trim().max(8192).optional(),
  defaultModel: z.string().trim().max(200).optional(),
  visionModel: z.string().trim().max(200).optional(),
});
export type ProviderInput = z.input<typeof fields>;

export async function prepareProvider(input: ProviderInput, existing?: ProviderCredential, discover = false) {
  const parsed = fields.safeParse(input);
  if (!parsed.success) return err("Check the provider, display label and model.");
  const { provider, label, apiKey, defaultModel, visionModel } = parsed.data;
  const meta = PROVIDER_CATALOG[provider];
  const baseUrl = parsed.data.baseUrl || meta.defaultBaseUrl;
  if (!baseUrl) return err("Enter a base URL for this provider.");
  // A stored secret is bound to its provider and endpoint, including when
  // previewing a model list or testing edits before saving them.
  if (
    !apiKey &&
    existing?.apiKeyCiphertext &&
    (provider !== existing.provider || baseUrl !== (existing.baseUrl ?? meta.defaultBaseUrl))
  ) {
    return err("Enter a new key when changing the provider or base URL.");
  }
  if (meta.needsKey && !apiKey && !existing?.apiKeyCiphertext) return err("Enter an API key.");
  if (!discover && !defaultModel && !meta.defaultModel) return err("Enter a model name.");
  try {
    const url = new URL(baseUrl);
    if (url.username || url.password || url.hash || url.search)
      return err("Use a base URL without credentials, query or fragment.");
    await validateProviderBaseUrl(baseUrl, provider);
  } catch {
    return err("Check the provider URL and network access. Remote providers require HTTPS.");
  }
  const encoded = apiKey ? encrypt(apiKey) : null;
  return ok({
    provider,
    label,
    baseUrl,
    defaultModel: defaultModel || meta.defaultModel,
    // An explicit blank follows the text model, including after later edits.
    visionModel: (visionModel ?? meta.defaultVisionModel) || null,
    apiKeyCiphertext: encoded?.ciphertext ?? existing?.apiKeyCiphertext ?? null,
    apiKeyIv: encoded?.iv ?? existing?.apiKeyIv ?? null,
    apiKeyTag: encoded?.tag ?? existing?.apiKeyTag ?? null,
    apiKeyTail: apiKey ? maskKey(apiKey) : (existing?.apiKeyTail ?? null),
  });
}
