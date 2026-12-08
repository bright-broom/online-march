CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"farm_order_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"actor_source" text DEFAULT 'admin' NOT NULL,
	"actor_id" text,
	"stripe_refund_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_amount_pos_chk" CHECK ("refunds"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "farms" DROP CONSTRAINT "farms_owner_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_farm_order_id_farm_orders_id_fk" FOREIGN KEY ("farm_order_id") REFERENCES "public"."farm_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "refunds_farm_order_idx" ON "refunds" USING btree ("farm_order_id");--> statement-breakpoint
ALTER TABLE "farm_orders" ADD CONSTRAINT "farm_orders_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_orders" ADD CONSTRAINT "farm_orders_clawback_payout_id_payouts_id_fk" FOREIGN KEY ("clawback_payout_id") REFERENCES "public"."payouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farms" ADD CONSTRAINT "farms_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "farm_orders_payout_idx" ON "farm_orders" USING btree ("payout_id");--> statement-breakpoint
CREATE INDEX "farm_orders_clawback_payout_idx" ON "farm_orders" USING btree ("clawback_payout_id");--> statement-breakpoint
CREATE INDEX "orders_status_created_idx" ON "orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "orders_stripe_session_idx" ON "orders" USING btree ("stripe_session_id");--> statement-breakpoint
CREATE INDEX "orders_stripe_pi_idx" ON "orders" USING btree ("stripe_payment_intent_id");--> statement-breakpoint
CREATE INDEX "payouts_status_scheduled_idx" ON "payouts" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_user_product_no_order_uq" ON "reviews" USING btree ("user_id","product_id") WHERE "reviews"."farm_order_id" is null;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_used_count_nonneg_chk" CHECK ("coupons"."used_count" >= 0);--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_value_nonneg_chk" CHECK ("coupons"."value" >= 0);--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_min_subtotal_nonneg_chk" CHECK ("coupons"."min_subtotal" >= 0);--> statement-breakpoint
ALTER TABLE "farm_orders" ADD CONSTRAINT "farm_orders_subtotal_nonneg_chk" CHECK ("farm_orders"."subtotal" >= 0);--> statement-breakpoint
ALTER TABLE "farm_orders" ADD CONSTRAINT "farm_orders_shipping_nonneg_chk" CHECK ("farm_orders"."shipping_fee" >= 0);--> statement-breakpoint
ALTER TABLE "farm_orders" ADD CONSTRAINT "farm_orders_discount_nonneg_chk" CHECK ("farm_orders"."discount" >= 0);--> statement-breakpoint
ALTER TABLE "farm_orders" ADD CONSTRAINT "farm_orders_commission_bps_chk" CHECK ("farm_orders"."commission_rate_bps" >= 0 and "farm_orders"."commission_rate_bps" <= 10000);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_qty_pos_chk" CHECK ("order_items"."quantity" > 0);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_unit_price_nonneg_chk" CHECK ("order_items"."unit_price" >= 0);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_line_total_nonneg_chk" CHECK ("order_items"."line_total" >= 0);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tax_rate_chk" CHECK ("order_items"."tax_rate" >= 0 and "order_items"."tax_rate" <= 100);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_subtotal_nonneg_chk" CHECK ("orders"."subtotal" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shipping_nonneg_chk" CHECK ("orders"."shipping_total" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_nonneg_chk" CHECK ("orders"."discount_total" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_nonneg_chk" CHECK ("orders"."total" >= 0);--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_refund_adj_nonneg_chk" CHECK ("payouts"."refund_adjustment" >= 0);--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_order_count_nonneg_chk" CHECK ("payouts"."order_count" >= 0);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_stock_nonneg_chk" CHECK ("product_variants"."stock" >= 0);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_price_nonneg_chk" CHECK ("product_variants"."price" >= 0);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_weight_pos_chk" CHECK ("product_variants"."weight_grams" > 0);--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range_chk" CHECK ("reviews"."rating" >= 1 and "reviews"."rating" <= 5);