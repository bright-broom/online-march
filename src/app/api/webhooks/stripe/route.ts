import { NextResponse } from "next/server";
import { features } from "@/lib/env";
import { expireUnpaidOrder, markOrderPaid, recordAwaitingPayment } from "@/server/services/orders";
import { closeDispute, recordDispute } from "@/server/services/disputes";
import { syncFarmPayoutReady } from "@/server/services/payments/connect";
import { constructWebhookEvent, fetchPaymentDetails } from "@/server/services/payments/stripe";

/** Stripe webhook: checkout completion/expiry, chargebacks (charge.dispute.*) and Connect onboarding status. */
export async function POST(req: Request) {
  if (!features.stripe) return NextResponse.json({ error: "stripe disabled" }, { status: 404 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing signature" }, { status: 400 });
  let event;
  try {
    event = constructWebhookEvent(await req.text(), signature);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  const now = new Date();
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object;
      const orderId = s.metadata?.orderId;
      if (!orderId) break;
      const paymentIntentId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id;
      // Which method was used (and, for コンビニ払い, where the payment slip is) only lives on the PaymentIntent.
      const details = paymentIntentId ? await fetchPaymentDetails(paymentIntentId) : null;
      if (s.payment_status === "paid") {
        await markOrderPaid(orderId, { paymentIntentId, sessionId: s.id, method: details?.method, now });
      } else {
        // コンビニ払い等: 支払い番号が出ただけ。入金は async_payment_succeeded で確定する
        await recordAwaitingPayment(orderId, {
          paymentIntentId, sessionId: s.id,
          method: details?.method ?? null, voucherUrl: details?.voucherUrl ?? null, dueAt: details?.dueAt ?? null, now,
        });
      }
      break;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const orderId = event.data.object.metadata?.orderId;
      if (orderId) await expireUnpaidOrder(orderId, now);
      break;
    }
    // チャージバック（Phase 5 ⑦）: 届いたら運営に通知、負けたら生産者の負担を次の精算で差し引く（services/disputes.ts）
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      const d = event.data.object;
      const input = {
        id: d.id,
        paymentIntentId: typeof d.payment_intent === "string" ? d.payment_intent : (d.payment_intent?.id ?? null),
        amount: d.amount,
        reason: d.reason,
        status: d.status,
        evidenceDueBy: d.evidence_details?.due_by ? new Date(d.evidence_details.due_by * 1000) : null,
      };
      if (event.type === "charge.dispute.closed") await closeDispute(input, now);
      else await recordDispute(input);
      break;
    }
    case "account.updated": {
      // v1 snapshot event (still sent for v2 accounts): re-read readiness through Accounts v2
      await syncFarmPayoutReady(event.data.object.id);
      break;
    }
  }
  return NextResponse.json({ received: true });
}
