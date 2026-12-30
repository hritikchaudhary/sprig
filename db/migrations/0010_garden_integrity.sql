-- Keep a full recovery copy of each conflicting group, including its winner.
-- Never attach records lacking a verified owner to the first account.
LOCK TABLE settings, schedules, plants IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
CREATE TABLE settings_recovery_0010 AS
SELECT s.*, row_number() OVER (
  PARTITION BY user_id ORDER BY (onboarded_at IS NOT NULL) DESC, updated_at DESC, id
) AS preference_rank
FROM settings s WHERE user_id IN (
  SELECT user_id FROM settings WHERE user_id IS NOT NULL GROUP BY user_id HAVING count(*) > 1
);
--> statement-breakpoint
DELETE FROM settings s USING settings_recovery_0010 r
WHERE s.id = r.id AND r.preference_rank > 1;
--> statement-breakpoint
-- Fail closed if any duplicate opted out of AI.
UPDATE settings s SET ai_enabled = false
WHERE EXISTS (SELECT 1 FROM settings_recovery_0010 r WHERE r.user_id = s.user_id AND r.ai_enabled IS FALSE);
--> statement-breakpoint
UPDATE schedules s SET user_id = p.user_id
FROM plants p JOIN "user" u ON p.user_id = u.id
WHERE s.plant_id = p.id AND s.user_id IS NULL;
--> statement-breakpoint
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM schedules s LEFT JOIN plants p ON p.id = s.plant_id
            WHERE s.user_id IS NULL OR s.user_id IS DISTINCT FROM p.user_id) THEN
   RAISE WARNING 'Unresolved schedule ownership. Inspect schedules and plants before use.';
 END IF;
END $$;
--> statement-breakpoint
DROP INDEX "settings_user_idx";
--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "id" SET DEFAULT gen_random_uuid()::text;
--> statement-breakpoint
ALTER TABLE "care_log" ADD COLUMN "schedule_id" text;
--> statement-breakpoint
ALTER TABLE "care_log" ADD COLUMN "applied_revision" text;
--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "request_id" text;
--> statement-breakpoint
ALTER TABLE "plants" ADD COLUMN "request_id" text;
--> statement-breakpoint
ALTER TABLE "schedules" ADD COLUMN "revision" text DEFAULT gen_random_uuid()::text NOT NULL;
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "notify_dust" boolean DEFAULT true;
--> statement-breakpoint
CREATE UNIQUE INDEX "photos_plant_request" ON "photos" USING btree ("user_id","plant_id","request_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "plants_owner_request" ON "plants" USING btree ("user_id","request_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "settings_owner_unique" ON "settings" USING btree ("user_id");
--> statement-breakpoint
-- Every writer, including background edits and SQL, invalidates old Undo actions.
CREATE FUNCTION rotate_schedule_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := gen_random_uuid()::text;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER schedule_revision BEFORE UPDATE ON schedules
FOR EACH ROW EXECUTE FUNCTION rotate_schedule_revision();
