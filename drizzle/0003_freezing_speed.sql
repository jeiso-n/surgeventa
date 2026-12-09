CREATE TABLE "oauth_authorization_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"state_hash" text NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"return_to" text DEFAULT '/accounts' NOT NULL,
	"encrypted_code_verifier" text,
	"code_challenge_method" text,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_authorization_states_state_hash_unique" UNIQUE("state_hash")
);
--> statement-breakpoint
ALTER TABLE "oauth_authorization_states" ADD CONSTRAINT "oauth_authorization_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_authorization_states" ADD CONSTRAINT "oauth_authorization_states_session_id_auth_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."auth_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_auth_states_user_id_idx" ON "oauth_authorization_states" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "oauth_auth_states_expires_at_idx" ON "oauth_authorization_states" USING btree ("expires_at");