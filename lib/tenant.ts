import "server-only";
import { cache } from "react";
import { getImplicitOwner } from "./implicit-owner";
import { redirect } from "next/navigation";
import { returnPath } from "./return-path";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { unscopedDb } from "@/lib/db";
import { user } from "@/db/auth-schema";
import { isSingleUser } from "@/lib/mode";

// The tenancy backstop. Every user-facing action / RSC query MUST resolve the
// caller's id through these helpers so reads, inserts, and id-scoped mutations
// stay scoped to one owner.
//
// In MULTI-user mode the id comes from the Better Auth session (routes are also
// gated by proxy.ts). An expired cookie redirects to sign-in with a safe return path.
//
// In SINGLE-user mode (the self-host default) there is no login: every request
// resolves to the one implicit owner — the sole row in `user`, created lazily on
// first use. The per-user scoping below is unchanged; it simply always uses that
// id, so the data model and the cross-tenant guarantees still hold.

// Reuse the result only within this render. A process-wide ID can outlive
// changes to the database or its account mode.
const singleOwnerId = cache(getImplicitOwner);
const currentSession = cache(async () => auth.api.getSession({ headers: await headers() }));

export async function requireUserId(): Promise<string> {
  if (isSingleUser()) return singleOwnerId();
  const s = await currentSession();
  if (!s?.user?.id) {
    const path = returnPath((await headers()).get("x-sprig-path"));
    redirect("/sign-in?redirect=" + encodeURIComponent(path));
  }
  return s.user.id;
}

export async function getOptionalUserId(): Promise<string | null> {
  if (isSingleUser()) return singleOwnerId();
  const s = await currentSession();
  return s?.user?.id ?? null;
}

/**
 * The install owner = the oldest user row. In single-user mode this is the sole
 * implicit owner; in multi-user mode it's whoever set the instance up first. We
 * treat them as the admin allowed to manage the shared (null-user) provider
 * credential pool — see lib/actions/providers.ts. Read-only (never creates).
 */
async function oldestUserId(): Promise<string | null> {
  const [row] = await unscopedDb.select({ id: user.id }).from(user).orderBy(user.createdAt).limit(1);
  return row?.id ?? null;
}

/**
 * Whether `userId` may manage shared (operator-pool) provider credentials.
 * Always true in single-user mode (the owner owns everything); in multi-user
 * mode only the install owner (oldest user) qualifies.
 */
export async function isAdmin(userId: string): Promise<boolean> {
  if (isSingleUser()) return userId === (await singleOwnerId());
  return userId === (await oldestUserId());
}

export async function getCurrentUser() {
  if (isSingleUser()) {
    const id = await singleOwnerId();
    const [row] = await unscopedDb.select().from(user).where(eq(user.id, id)).limit(1);
    return row ?? null;
  }
  const s = await currentSession();
  return s?.user ?? null;
}
