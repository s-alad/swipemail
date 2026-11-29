CREATE TABLE "cleanup" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"action" text NOT NULL,
	"rule" jsonb NOT NULL,
	"folders" text[] NOT NULL,
	"ran_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "swipe" ADD COLUMN "folders" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "swipe" ADD COLUMN "cleanup_id" integer;--> statement-breakpoint
ALTER TABLE "cleanup" ADD CONSTRAINT "cleanup_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swipe" ADD CONSTRAINT "swipe_cleanup_id_cleanup_id_fk" FOREIGN KEY ("cleanup_id") REFERENCES "public"."cleanup"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "swipe_user_email" ON "swipe" USING btree ("user_id","email_id");