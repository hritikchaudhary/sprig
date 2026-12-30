import "server-only";

export type SocialProvider = "github" | "google";

// Render the same complete credential pairs that Better Auth receives.
export function socialCredentials() {
  const out: Partial<Record<SocialProvider, { clientId: string; clientSecret: string }>> = {};
  for (const provider of ["github", "google"] as const) {
    const prefix = provider.toUpperCase();
    const clientId = process.env[prefix + "_CLIENT_ID"]?.trim();
    const clientSecret = process.env[prefix + "_CLIENT_SECRET"]?.trim();
    if (clientId && clientSecret) out[provider] = { clientId, clientSecret };
  }
  return out;
}

export function enabledSocialProviders(): SocialProvider[] {
  return Object.keys(socialCredentials()) as SocialProvider[];
}
