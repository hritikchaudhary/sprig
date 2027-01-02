import "server-only";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { createOllama } from "ollama-ai-provider-v2";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import type { ProviderCredential } from "@/db/schema";
import { decrypt } from "./crypto";
import { PROVIDER_CATALOG } from "./catalog";
export { PROVIDER_CATALOG, type ProviderMeta } from "./catalog";

export function decodeApiKey(cred: ProviderCredential): string | null {
  if (!cred.apiKeyCiphertext || !cred.apiKeyIv || !cred.apiKeyTag) return null;
  return decrypt({
    ciphertext: cred.apiKeyCiphertext,
    iv: cred.apiKeyIv,
    tag: cred.apiKeyTag,
  });
}

/* ---------------------------------------------------------------------------
 * SSRF protection for user-supplied base URLs.
 *
 * A user can configure an arbitrary `baseUrl` for openai-compatible / remote
 * providers. Without validation, an attacker (or a confused operator) could
 * point a credential at an internal address (cloud metadata at 169.254.169.254,
 * a LAN service, loopback admin panels, etc.) and have the server make
 * authenticated requests to it — a classic SSRF. We therefore:
 *   - require https for remote providers,
 *   - resolve the hostname and reject any private/loopback/link-local target,
 *   - normalize away decimal/octal/IPv4-mapped-IPv6 evasions.
 *
 * Local Ollama is an explicit exception: users legitimately self-host it on
 * localhost / the LAN, so we allow private destinations for that provider only.
 * -------------------------------------------------------------------------*/

function ipv4ToParts(addr: string): number[] | null {
  // Reject octal / decimal / hex encodings that resolvers/curl would still
  // dereference (e.g. 0x7f.1, 2130706433, 0177.0.0.1). Only accept canonical
  // dotted-decimal with no leading zeros.
  const parts = addr.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    if (p.length > 1 && p.startsWith("0")) return null; // leading-zero / octal
    const n = Number(p);
    if (n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isBlockedIp(raw: string): boolean {
  let addr = raw.trim();

  // Strip IPv4-mapped / IPv4-compatible IPv6 prefixes so e.g.
  // ::ffff:127.0.0.1 or ::ffff:7f00:1 are evaluated as the embedded IPv4.
  const mapped = addr.match(/^::ffff:(.+)$/i);
  if (mapped?.[1]) {
    const inner = mapped[1]!;
    if (isIP(inner) === 4) addr = inner;
    else {
      // ::ffff:7f00:1 form — decode the trailing 32 bits to dotted quad.
      const hex = inner.replace(/:/g, "");
      if (/^[0-9a-f]{1,8}$/i.test(hex)) {
        const v = parseInt(hex, 16);
        addr = [
          (v >>> 24) & 0xff,
          (v >>> 16) & 0xff,
          (v >>> 8) & 0xff,
          v & 0xff,
        ].join(".");
      }
    }
  }

  const kind = isIP(addr);
  if (kind === 4) {
    const parts = ipv4ToParts(addr);
    if (!parts) return true; // non-canonical encoding — treat as hostile
    const [a, b] = parts as [number, number, number, number];
    if (a === 0) return true; // 0.0.0.0/8 (incl. 0.0.0.0)
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (incl. metadata)
    return false;
  }
  if (kind === 6) {
    const lower = addr.toLowerCase();
    if (lower === "::1" || lower === "::") return true; // loopback / unspecified
    // fc00::/7 unique-local (fc.. and fd..)
    const head = lower.split(":")[0] ?? "";
    if (/^f[cd][0-9a-f]{0,2}$/.test(head)) return true;
    // fe80::/10 link-local
    if (/^fe[89ab][0-9a-f]?$/.test(head)) return true;
    // NAT64 well-known prefix 64:ff9b::/96 — the embedded IPv4 (last 32 bits)
    // is translated to a real v4 on NAT64 networks, so re-check the embedded v4.
    if (lower.startsWith("64:ff9b::")) {
      const rest = lower.slice("64:ff9b::".length);
      if (rest.includes(".")) {
        if (isBlockedIp(rest)) return true;
      } else {
        const hex = rest
          .split(":")
          .filter(Boolean)
          .join("")
          .slice(-8)
          .padStart(8, "0");
        if (/^[0-9a-f]{8}$/.test(hex)) {
          const v = parseInt(hex, 16);
          const v4 = [
            (v >>> 24) & 0xff,
            (v >>> 16) & 0xff,
            (v >>> 8) & 0xff,
            v & 0xff,
          ].join(".");
          if (isBlockedIp(v4)) return true;
        }
      }
    }
    return false;
  }
  // Not a recognizable IP literal.
  return false;
}

/**
 * Validate a user-supplied provider base URL against SSRF. Throws on a
 * disallowed destination. For `ollama-local`, LAN/loopback is permitted; every
 * other provider type must be https and resolve only to public addresses.
 */
export async function validateProviderBaseUrl(
  rawUrl: string,
  providerType: string,
): Promise<void> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid base URL: ${rawUrl}`);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, ""); // strip IPv6 brackets

  if (providerType === "ollama-local") {
    // Self-hosted Ollama on localhost / LAN is the whole point — allow it.
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error(`Base URL must use http(s): ${rawUrl}`);
    }
    return;
  }

  // Remote / openai-compatible: require https.
  if (url.protocol !== "https:") {
    throw new Error(
      `Remote provider base URL must use https (got ${url.protocol || "no scheme"}): ${rawUrl}`,
    );
  }

  const lowerHost = hostname.toLowerCase();
  if (lowerHost === "localhost") {
    throw new Error(`Base URL points to a disallowed host: ${hostname}`);
  }

  // If the host is an IP literal, check it directly. Otherwise resolve via DNS
  // and reject if ANY resolved address is private/loopback/link-local. (DNS
  // rebinding still applies at request time, but this blocks the obvious cases
  // and named pointers to internal addresses.)
  if (isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error(`Base URL resolves to a disallowed address: ${hostname}`);
    }
    return;
  }

  let resolved: { address: string }[];
  try {
    resolved = await lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve base URL host: ${hostname}`);
  }
  if (resolved.length === 0) {
    throw new Error(`Base URL host did not resolve: ${hostname}`);
  }
  for (const r of resolved) {
    if (isBlockedIp(r.address)) {
      throw new Error(
        `Base URL resolves to a disallowed address (${r.address}): ${hostname}`,
      );
    }
  }
}

/** Host portion (lowercased, no brackets) of a URL, or null if unparseable. */
function hostOf(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Wrap fetch so the credential's bearer key is never sent to a host other than
 * the one the credential is bound to (`boundHost`). The provider SDKs build
 * request URLs from the configured baseURL, but a redirect or a crafted model
 * id could still steer a request elsewhere; this strips the Authorization
 * header whenever the outgoing host diverges, so a key for host A can never
 * leak to host B.
 */
const PROVIDER_AUTH_HEADERS = [
  "authorization",
  "x-api-key",
  "x-goog-api-key",
  "api-key",
];

function hostBoundFetch(boundHost: string | null): typeof fetch {
  return async (input, init) => {
    const reqHost = hostOf(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url,
    );
    // redirect:"manual" — never let the HTTP client transparently follow a 3xx.
    // A malicious/compromised provider endpoint could 302 to cloud metadata
    // (169.254.169.254) or a LAN host, bypassing the baseURL SSRF check and
    // leaking the bearer key on the redirected hop. With manual redirects the
    // provider SDK receives the unfollowed 3xx and the call fails loudly.
    // NOTE(phase-e): full DNS-rebinding protection (pinning the validated IP at
    // connect time) lands with the managed proxy, where untrusted baseURLs are
    // the real threat; self-host BYOK users control their own endpoints.
    if (boundHost && reqHost && reqHost !== boundHost) {
      const headers = new Headers(
        init?.headers ??
          (input instanceof Request ? input.headers : undefined),
      );
      for (const h of PROVIDER_AUTH_HEADERS) headers.delete(h);
      return fetch(input as Request | string | URL, {
        ...init,
        headers,
        redirect: "manual",
      });
    }
    return fetch(input as Request | string | URL, {
      ...init,
      redirect: "manual",
    });
  };
}

export async function modelFor(
  cred: ProviderCredential,
  modelOverride?: string | null,
): Promise<LanguageModelV4> {
  const meta = PROVIDER_CATALOG[cred.provider];
  const model =
    modelOverride ?? cred.defaultModel ?? meta.defaultModel ?? "";
  if (!model) throw new Error(`No model specified for provider ${cred.provider}`);

  const apiKey = decodeApiKey(cred);
  const baseURL = cred.baseUrl ?? meta.defaultBaseUrl ?? undefined;

  // SSRF guard: validate any base URL we are about to hand to the HTTP client.
  if (baseURL) {
    await validateProviderBaseUrl(baseURL, cred.provider);
  }

  // Host binding: the bearer key is bound to the credential's stored base URL
  // host. The wrapped fetch drops Authorization for any request that diverges
  // from that host, so the key can never be replayed to a different origin.
  const boundHost = hostOf(cred.baseUrl ?? meta.defaultBaseUrl);
  const boundFetch = hostBoundFetch(boundHost);

  switch (cred.provider) {
    case "ollama-cloud":
    case "ollama-local": {
      const headers: Record<string, string> = {};
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      const ollama = createOllama({ baseURL, headers, fetch: boundFetch });
      return ollama(model);
    }
    case "openai": {
      if (!apiKey) throw new Error("OpenAI provider requires an API key");
      const openai = createOpenAI({ apiKey, baseURL, fetch: boundFetch });
      return openai(model);
    }
    case "anthropic": {
      if (!apiKey) throw new Error("Anthropic provider requires an API key");
      const anthropic = createAnthropic({ apiKey, baseURL, fetch: boundFetch });
      return anthropic(model);
    }
    case "google": {
      if (!apiKey) throw new Error("Google provider requires an API key");
      const google = createGoogleGenerativeAI({
        apiKey,
        baseURL,
        fetch: boundFetch,
      });
      return google(model);
    }
    case "openai-compatible": {
      if (!baseURL)
        throw new Error("OpenAI-compatible provider requires a baseURL");
      const compat = createOpenAICompatible({
        name: cred.label,
        baseURL,
        apiKey: apiKey ?? undefined,
        fetch: boundFetch,
      });
      return compat(model);
    }
  }
}
