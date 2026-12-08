CREATE TYPE "public"."consent_context" AS ENUM('signup', 'order', 'farm_application', 'reconsent');--> statement-breakpoint
CREATE TYPE "public"."legal_document" AS ENUM('terms', 'privacy');--> statement-breakpoint
CREATE TABLE "terms_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"document" "legal_document" NOT NULL,
	"version" text NOT NULL,
	"context" "consent_context" NOT NULL,
	"order_id" uuid,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "terms_consents" ADD CONSTRAINT "terms_consents_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_consents" ADD CONSTRAINT "terms_consents_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "terms_consents_user_doc_idx" ON "terms_consents" USING btree ("user_id","document","accepted_at");--> statement-breakpoint
CREATE INDEX "terms_consents_order_idx" ON "terms_consents" USING btree ("order_id");