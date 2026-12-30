import "server-only";
import { socialCredentials } from "./social";
import { authConfig } from "./auth-config";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { unscopedDb } from "@/lib/db";
import * as authSchema from "@/db/auth-schema";

const socialProviders = socialCredentials();
const { baseURL, secret } = authConfig();

export const auth = betterAuth({
  baseURL,
  secret,
  trustedOrigins: [baseURL],
  database: drizzleAdapter(unscopedDb, {
    provider: "pg",
    schema: { ...authSchema },
  }),
  emailAndPassword: { enabled: true },
  // Secure cookies only over HTTPS. Self-hosting over plain HTTP on a trusted
  // private network (LAN/VPN) needs non-secure cookies, otherwise the browser
  // drops the session cookie and login can't persist. Prefer HTTPS in production.
  advanced: { useSecureCookies: baseURL.startsWith("https://") },
  ...(Object.keys(socialProviders).length ? { socialProviders } : {}),
  // nextCookies() must be the LAST plugin so it can set cookies on responses
  // returned from server actions.
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
