CREATE TABLE "post_platform_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"platform" "platform" NOT NULL,
	"caption_override" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "post_platform_drafts" ADD CONSTRAINT "post_platform_drafts_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "post_platform_drafts_post_platform_uidx" ON "post_platform_drafts" USING btree ("post_id","platform");--> statement-breakpoint
CREATE INDEX "post_platform_drafts_post_id_idx" ON "post_platform_drafts" USING btree ("post_id");