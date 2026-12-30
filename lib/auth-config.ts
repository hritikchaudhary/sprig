import { isSingleUser } from "./mode";

export function authConfig() {
  const origin = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim();
  const baseURL = process.env.BETTER_AUTH_URL?.trim() || origin || "http://localhost:3000";
  if (origin && origin !== baseURL) throw new Error("Better Auth and app origins must match");
  if (!/^https?:\/\//.test(baseURL) || !URL.canParse(baseURL) || new URL(baseURL).origin !== baseURL) {
    throw new Error("Configure a valid app origin without a path");
  }
  const dedicated = process.env.BETTER_AUTH_SECRET?.trim();
  const fallback = process.env.APP_ENCRYPTION_KEY?.trim();
  if (dedicated && dedicated.length < 32)
    throw new Error("Use at least 32 random characters for BETTER_AUTH_SECRET");
  if (!isSingleUser() && (!dedicated || dedicated === fallback)) {
    throw new Error("Multi-user mode requires a random BETTER_AUTH_SECRET of at least 32 characters");
  }
  return { baseURL, secret: dedicated || fallback };
}
