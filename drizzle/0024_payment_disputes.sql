CREATE TABLE "dispute_deductions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dispute_id" uuid NOT NULL,
	"farm_id" uuid NOT NULL,
	"farm_order_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"payout_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dispute_deductions_amount_pos_chk" CHECK ("dispute_deductions"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"stripe_dispute_id" text NOT NULL,
	"amount" integer NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"evidence_due_by" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "dispute_adjustment" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "dispute_deductions" ADD CONSTRAINT "dispute_deductions_dispute_id_payment_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."payment_disputes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute_deductions" ADD CONSTRAINT "dispute_deductions_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute_deductions" ADD CONSTRAINT "dispute_deductions_farm_order_id_farm_orders_id_fk" FOREIGN KEY ("farm_order_id") REFERENCES "public"."farm_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute_deductions" ADD CONSTRAINT "dispute_deductions_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_disputes" ADD CONSTRAINT "payment_disputes_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dispute_deductions_dispute_fo_uq" ON "dispute_deductions" USING btree ("dispute_id","farm_order_id");--> statement-breakpoint
CREATE INDEX "dispute_deductions_farm_payout_idx" ON "dispute_deductions" USING btree ("farm_id","payout_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_disputes_stripe_uq" ON "payment_disputes" USING btree ("stripe_dispute_id");--> statement-breakpoint
CREATE INDEX "payment_disputes_order_idx" ON "payment_disputes" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_dispute_adj_nonneg_chk" CHECK ("payouts"."dispute_adjustment" >= 0);