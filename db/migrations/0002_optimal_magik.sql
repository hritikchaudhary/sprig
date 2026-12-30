DROP INDEX "collections_name_uniq";--> statement-breakpoint
DROP INDEX "notifs_dedupe_uniq";--> statement-breakpoint
DROP INDEX "provider_creds_label_uniq";--> statement-breakpoint
DROP INDEX "routing_callsite_pos_uniq";--> statement-breakpoint
DROP INDEX "rooms_name_uniq";--> statement-breakpoint
DROP INDEX "tags_name_uniq";--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "care_log" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "notifications_sent" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "plant_collections" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "plant_tags" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "plants" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "provider_credentials" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "provider_routing" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "schedules" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_log" ADD CONSTRAINT "care_log_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications_sent" ADD CONSTRAINT "notifications_sent_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_collections" ADD CONSTRAINT "plant_collections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_tags" ADD CONSTRAINT "plant_tags_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plants" ADD CONSTRAINT "plants_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_credentials" ADD CONSTRAINT "provider_credentials_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_routing" ADD CONSTRAINT "provider_routing_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_user_idx" ON "audit_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "care_log_user_idx" ON "care_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collections_user_idx" ON "collections" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notes_user_idx" ON "notes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notifs_user_idx" ON "notifications_sent" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "photos_user_idx" ON "photos" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "plant_collections_user_idx" ON "plant_collections" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "plant_tags_user_idx" ON "plant_tags" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "plants_user_idx" ON "plants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "provider_creds_user_idx" ON "provider_credentials" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "routing_user_idx" ON "provider_routing" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "rooms_user_idx" ON "rooms" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "schedules_user_idx" ON "schedules" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "settings_user_idx" ON "settings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tags_user_idx" ON "tags" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tasks_user_idx" ON "tasks" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "collections_name_uniq" ON "collections" USING btree ("user_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "notifs_dedupe_uniq" ON "notifications_sent" USING btree ("user_id","plant_id","task_type","due_bucket","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_creds_label_uniq" ON "provider_credentials" USING btree ("user_id","label");--> statement-breakpoint
CREATE UNIQUE INDEX "routing_callsite_pos_uniq" ON "provider_routing" USING btree ("user_id","call_site","position");--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_name_uniq" ON "rooms" USING btree ("user_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_name_uniq" ON "tags" USING btree ("user_id","name");