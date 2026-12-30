import { afterEach, expect, it, vi } from "vitest";
import { authConfig } from "@/lib/auth-config";

afterEach(() => vi.unstubAllEnvs());
it("inherits the strong single-user fallback and app origin for blank sample values", () => {
  vi.stubEnv("AUTH_MODE", "single")
    .stubEnv("BETTER_AUTH_SECRET", " ")
    .stubEnv("BETTER_AUTH_URL", "")
    .stubEnv("NEXT_PUBLIC_APP_ORIGIN", "http://localhost:3010");
  expect(authConfig()).toEqual({ secret: process.env.APP_ENCRYPTION_KEY, baseURL: "http://localhost:3010" });
});
it("requires a dedicated multi-user secret and matching origins", () => {
  vi.stubEnv("AUTH_MODE", "multi")
    .stubEnv("BETTER_AUTH_SECRET", "short")
    .stubEnv("BETTER_AUTH_URL", "")
    .stubEnv("NEXT_PUBLIC_APP_ORIGIN", "http://localhost:3010");
  expect(authConfig).toThrow(/BETTER_AUTH_SECRET/);
  vi.stubEnv("BETTER_AUTH_SECRET", crypto.randomUUID());
  expect(authConfig().secret).toBe(process.env.BETTER_AUTH_SECRET);
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  expect(authConfig).toThrow(/match/);
});
it("rejects an explicitly short secret even for a single-owner installation", () => {
  vi.stubEnv("AUTH_MODE", "single").stubEnv("BETTER_AUTH_SECRET", "small");
  expect(authConfig).toThrow(/BETTER_AUTH_SECRET/);
});
it("does not share the application encryption key as the multi-user session secret", () => {
  vi.stubEnv("AUTH_MODE", "multi").stubEnv("BETTER_AUTH_SECRET", process.env.APP_ENCRYPTION_KEY);
  expect(authConfig).toThrow(/BETTER_AUTH_SECRET/);
});
it("ignores whitespace-only OAuth settings and incomplete pairs", async () => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "  ")
    .stubEnv("GOOGLE_CLIENT_SECRET", crypto.randomUUID())
    .stubEnv("GITHUB_CLIENT_ID", crypto.randomUUID())
    .stubEnv("GITHUB_CLIENT_SECRET", " ");
  const { enabledSocialProviders } = await import("@/lib/social");
  expect(enabledSocialProviders()).toEqual([]);
});

it("keeps malformed origins out of configuration diagnostics", () => {
  vi.stubEnv("BETTER_AUTH_URL", "https://[invalid").stubEnv("NEXT_PUBLIC_APP_ORIGIN", "");
  expect(authConfig).toThrow(/^Configure a valid app origin without a path$/);
});
