ALTER TABLE "farms" ADD COLUMN "seller_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "farms" ADD COLUMN "seller_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "farms" ADD COLUMN "disclose_on_request" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "farms" ADD COLUMN "return_policy_note" text DEFAULT '' NOT NULL;