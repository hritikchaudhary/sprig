import "server-only";
import { sql } from "drizzle-orm";
import type { DB } from "@/lib/db";

// Historical foreign keys are by id and can cascade into records with an
// unknown or different owner. The table names come from the schema only.
const relations = [
  ["plants", "room_id", "rooms"],
  ["plants", "parent_plant_id", "plants"],
  ["plants", "hero_photo_id", "photos"],
  ["notes", "photo_id", "photos"],
  ["plant_tags", "tag_id", "tags"],
  ["plant_collections", "collection_id", "collections"],
  ...[
    "photos",
    "notes",
    "schedules",
    "care_log",
    "tasks",
    "plant_tags",
    "plant_collections",
    "notifications_sent",
  ].map((table) => [table, "plant_id", "plants"]),
];
type Target = { table: "rooms" | "tags" | "collections" | "plants" | "photos"; id: string };
export const ownershipError =
  "Some linked records have conflicting ownership. Ask the operator to check them before deleting.";

// Lock the target row in the calling transaction first. A plant also owns
// the photos about to be removed, which can be referenced by other records.
// A full restore checks the whole garden in both directions.
export async function hasOwnerConflict(db: Pick<DB, "execute">, owner: string, target?: Target) {
  const checks = relations.flatMap(([child, field, parent]) => {
    const nestedPhoto = target?.table === "plants" && parent === "photos";
    if (target && parent !== target.table && !nestedPhoto) return [];
    const scope = target
      ? sql`p.user_id=${owner} AND ${nestedPhoto ? sql`p.plant_id` : sql`p.id`}=${target.id}`
      : sql`(c.user_id=${owner} OR p.user_id=${owner})`;
    const wrongPlant =
      parent === "photos"
        ? sql`OR p.plant_id IS DISTINCT FROM ${child === "plants" ? sql`c.id` : sql`c.plant_id`}`
        : sql``;
    return [
      sql`
      SELECT 1 FROM ${sql.identifier(child)} c JOIN ${sql.identifier(parent)} p
      ON c.${sql.identifier(field)}=p.id WHERE ${scope}
      AND (c.user_id IS DISTINCT FROM p.user_id ${wrongPlant})`,
    ];
  });
  const { rows } = await db.execute<{ mixed: boolean }>(
    sql`SELECT EXISTS(${sql.join(checks, sql` UNION ALL `)}) AS mixed`,
  );
  return rows[0].mixed;
}
