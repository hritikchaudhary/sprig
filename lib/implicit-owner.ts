import "server-only";
import { eq } from "drizzle-orm";
import { account, user } from "@/db/auth-schema";
import { unscopedDb as db, type DB } from "@/lib/db";

const placeholder = "owner@localhost";

// A missing AUTH_MODE must never turn a registered account into a passwordless
// garden. This read-only check is shared by startup, requests and scheduled work.
export async function readImplicitOwner(source: Pick<DB, "select"> = db) {
  const rows = await source
    .select({ id: user.id, email: user.email, login: account.id })
    .from(user)
    .leftJoin(account, eq(account.userId, user.id))
    .limit(2);
  if (!rows.length) return null;
  if (rows.length > 1 || rows[0].login !== null || rows[0].email !== placeholder)
    throw new Error(
      "Single-user mode cannot open a database with accounts. Restore the original AUTH_MODE and database configuration.",
    );
  return rows[0].id;
}

export async function getImplicitOwner() {
  const existing = await readImplicitOwner();
  if (existing) return existing;
  await db
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Owner",
      email: placeholder,
      emailVerified: true,
    })
    .onConflictDoNothing();
  // The email uniqueness constraint also covers concurrent first visits.
  const id = await readImplicitOwner();
  if (!id) throw new Error("Could not initialize the single-user garden.");
  return id;
}
