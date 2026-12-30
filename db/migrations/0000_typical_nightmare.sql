CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"call_site" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"credential_id" text,
	"plant_id" text,
	"success" boolean NOT NULL,
	"error_message" text,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"latency_ms" integer,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care_log" (
	"id" text PRIMARY KEY NOT NULL,
	"plant_id" text NOT NULL,
	"task_type" text NOT NULL,
	"action" text NOT NULL,
	"reason" text,
	"snooze_days" integer,
	"occurred_at" bigint NOT NULL,
	"prior_next_due_at" bigint,
	"prior_last_completed_at" bigint,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collections" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" text PRIMARY KEY NOT NULL,
	"plant_id" text NOT NULL,
	"body" text NOT NULL,
	"photo_id" text,
	"occurred_at" bigint NOT NULL,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications_sent" (
	"id" text PRIMARY KEY NOT NULL,
	"plant_id" text,
	"task_type" text,
	"due_bucket" text NOT NULL,
	"kind" text NOT NULL,
	"title" text,
	"sent_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" text PRIMARY KEY NOT NULL,
	"plant_id" text NOT NULL,
	"filename" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"blurhash" text,
	"size_bytes" integer,
	"taken_at" bigint NOT NULL,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plant_collections" (
	"plant_id" text NOT NULL,
	"collection_id" text NOT NULL,
	CONSTRAINT "plant_collections_plant_id_collection_id_pk" PRIMARY KEY("plant_id","collection_id")
);
--> statement-breakpoint
CREATE TABLE "plant_tags" (
	"plant_id" text NOT NULL,
	"tag_id" text NOT NULL,
	CONSTRAINT "plant_tags_plant_id_tag_id_pk" PRIMARY KEY("plant_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "plants" (
	"id" text PRIMARY KEY NOT NULL,
	"nickname" text NOT NULL,
	"emoji" text,
	"species_id" text,
	"room_id" text,
	"hero_photo_id" text,
	"pot_type" text,
	"pot_diameter_cm" double precision,
	"soil_mix" text,
	"light_condition" text,
	"acquisition_date" bigint,
	"acquisition_source" text,
	"parent_plant_id" text,
	"archived_at" bigint,
	"health_score" integer DEFAULT 80,
	"health_score_updated_at" bigint,
	"notes" text,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"base_url" text,
	"api_key_ciphertext" text,
	"api_key_iv" text,
	"api_key_tag" text,
	"api_key_tail" text,
	"default_model" text,
	"vision_model" text,
	"enabled" boolean DEFAULT true,
	"last_used_at" bigint,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_routing" (
	"id" text PRIMARY KEY NOT NULL,
	"call_site" text NOT NULL,
	"position" integer NOT NULL,
	"credential_id" text NOT NULL,
	"model" text,
	"streaming" boolean DEFAULT true,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"emoji" text,
	"light_level" text,
	"notes" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedules" (
	"id" text PRIMARY KEY NOT NULL,
	"plant_id" text NOT NULL,
	"task_type" text NOT NULL,
	"interval_days" integer NOT NULL,
	"next_due_at" bigint NOT NULL,
	"last_completed_at" bigint,
	"enabled" boolean DEFAULT true,
	"custom_label" text,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" text PRIMARY KEY DEFAULT 'singleton' NOT NULL,
	"onboarded_at" bigint,
	"home_city" text,
	"home_lat" double precision,
	"home_lon" double precision,
	"experience_level" text DEFAULT 'beginner',
	"units" text DEFAULT 'ml',
	"week_start" integer DEFAULT 1,
	"language" text DEFAULT 'en',
	"theme_mode" text DEFAULT 'system',
	"quiet_hours_start" text DEFAULT '22:00',
	"quiet_hours_end" text DEFAULT '08:00',
	"digest_enabled" boolean DEFAULT true,
	"digest_at" text DEFAULT '08:00',
	"weekly_digest_enabled" boolean DEFAULT true,
	"auto_optimize_enabled" boolean DEFAULT false,
	"auto_optimize_day" integer DEFAULT 0,
	"auto_optimize_at" text DEFAULT '09:00',
	"notify_water" boolean DEFAULT true,
	"notify_fertilize" boolean DEFAULT true,
	"notify_repot" boolean DEFAULT true,
	"notify_prune" boolean DEFAULT false,
	"notify_mist" boolean DEFAULT false,
	"notify_rotate" boolean DEFAULT false,
	"notify_custom" boolean DEFAULT true,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "species" (
	"id" text PRIMARY KEY NOT NULL,
	"canonical_name" text NOT NULL,
	"common_name" text,
	"family" text,
	"care_profile" jsonb,
	"water_freq_days" integer,
	"fertilize_freq_days" integer,
	"repot_freq_days" integer,
	"prune_freq_days" integer,
	"mist_freq_days" integer,
	"rotate_freq_days" integer,
	"light_requirement" text,
	"soil_preference" text,
	"toxicity" text,
	"common_issues" jsonb,
	"generated_by" text,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"plant_id" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"due_at" bigint NOT NULL,
	"completed_at" bigint,
	"created_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "care_log" ADD CONSTRAINT "care_log_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications_sent" ADD CONSTRAINT "notifications_sent_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_collections" ADD CONSTRAINT "plant_collections_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_collections" ADD CONSTRAINT "plant_collections_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_tags" ADD CONSTRAINT "plant_tags_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_tags" ADD CONSTRAINT "plant_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plants" ADD CONSTRAINT "plants_species_id_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."species"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plants" ADD CONSTRAINT "plants_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_routing" ADD CONSTRAINT "provider_routing_credential_id_provider_credentials_id_fk" FOREIGN KEY ("credential_id") REFERENCES "public"."provider_credentials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_created_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_callsite_idx" ON "audit_log" USING btree ("call_site");--> statement-breakpoint
CREATE INDEX "care_log_plant_idx" ON "care_log" USING btree ("plant_id");--> statement-breakpoint
CREATE INDEX "care_log_occurred_idx" ON "care_log" USING btree ("occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "collections_name_uniq" ON "collections" USING btree ("name");--> statement-breakpoint
CREATE INDEX "notes_plant_idx" ON "notes" USING btree ("plant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notifs_dedupe_uniq" ON "notifications_sent" USING btree ("plant_id","task_type","due_bucket","kind");--> statement-breakpoint
CREATE INDEX "notifs_sent_at_idx" ON "notifications_sent" USING btree ("sent_at");--> statement-breakpoint
CREATE INDEX "photos_plant_idx" ON "photos" USING btree ("plant_id");--> statement-breakpoint
CREATE INDEX "photos_taken_idx" ON "photos" USING btree ("taken_at");--> statement-breakpoint
CREATE INDEX "plants_room_idx" ON "plants" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "plants_species_idx" ON "plants" USING btree ("species_id");--> statement-breakpoint
CREATE INDEX "plants_archived_idx" ON "plants" USING btree ("archived_at");--> statement-breakpoint
CREATE INDEX "plants_parent_idx" ON "plants" USING btree ("parent_plant_id");--> statement-breakpoint
CREATE INDEX "provider_creds_provider_idx" ON "provider_credentials" USING btree ("provider");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_creds_label_uniq" ON "provider_credentials" USING btree ("label");--> statement-breakpoint
CREATE UNIQUE INDEX "routing_callsite_pos_uniq" ON "provider_routing" USING btree ("call_site","position");--> statement-breakpoint
CREATE INDEX "routing_callsite_idx" ON "provider_routing" USING btree ("call_site");--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_name_uniq" ON "rooms" USING btree ("name");--> statement-breakpoint
CREATE INDEX "schedules_plant_idx" ON "schedules" USING btree ("plant_id");--> statement-breakpoint
CREATE INDEX "schedules_due_idx" ON "schedules" USING btree ("next_due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "schedules_plant_task_uniq" ON "schedules" USING btree ("plant_id","task_type","custom_label");--> statement-breakpoint
CREATE UNIQUE INDEX "species_canonical_uniq" ON "species" USING btree ("canonical_name");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_name_uniq" ON "tags" USING btree ("name");--> statement-breakpoint
CREATE INDEX "tasks_plant_idx" ON "tasks" USING btree ("plant_id");--> statement-breakpoint
CREATE INDEX "tasks_due_idx" ON "tasks" USING btree ("due_at");