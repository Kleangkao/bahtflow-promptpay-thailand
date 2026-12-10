import crypto from "crypto";
import { NextResponse } from "next/server";
import { getBahtFlowStore } from "@/lib/db/store";
import { reconcileProductionOrder } from "@/lib/reconciliation";
import { isUuid } from "@/lib/sandbox-guard";

export const runtime = "nodejs";

function verifyGaianWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
  signatureHeader: string
): boolean {
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(signatureHeader, "utf8");
  return expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Gaian Self-Serve Webhook Receiver (`/api/webhooks/gaian`).
 *
 * Reconciles pending payments server-side even when users close their browser
 * immediately after signing/broadcasting.
 *
 * Configure in Gaian Client Admin Portal -> Webhooks:
 *   URL: https://bahtflow.vercel.app/api/webhooks/gaian
 *   Events: order.status.updated, user.status.updated
 *   Env var: GAIAN_WEBHOOK_SECRET=<signing secret from portal>
 */
export async function POST(request: Request) {
  const secret = process.env.GAIAN_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "Gaian webhook secret is not configured." },
      { status: 503 }
    );
  }

  const signature = request.headers.get("x-gaian-signature") ?? "";
  const timestamp = request.headers.get("x-gaian-timestamp") ?? "";
  const eventType = request.headers.get("x-gaian-event") ?? "";
  const deliveryId = request.headers.get("x-gaian-delivery") ?? "";

  if (!signature || !timestamp || !eventType) {
    return NextResponse.json({ error: "Missing Gaian webhook headers." }, { status: 400 });
  }

  // Reject stale deliveries (> 5 minutes skew) to prevent replay attacks
  const tsSec = Number.parseInt(timestamp, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > 300) {
    return NextResponse.json({ error: "Stale webhook timestamp." }, { status: 401 });
  }

  const rawBody = await request.text();
  if (!verifyGaianWebhookSignature(secret, timestamp, rawBody, signature)) {
    return NextResponse.json({ error: "Invalid Gaian webhook signature." }, { status: 401 });
  }

  const store = getBahtFlowStore();

  // Deduplicate by X-Gaian-Delivery across serverless instances
  if (deliveryId) {
    const fresh = await store.consumeNonce(
      `gaian-wh:${deliveryId}`,
      Date.now() + 24 * 60 * 60 * 1000
    );
    if (!fresh) {
      return NextResponse.json({ received: true, duplicate: true });
    }
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (eventType === "order.status.updated") {
    const orderId = typeof payload.orderId === "string" ? payload.orderId : "";
    if (!isUuid(orderId)) {
      return NextResponse.json({ received: true, ignored: "invalid_order_id" });
    }

    const found = await store.findOrderByProviderOrderIdAnyUser(orderId);
    if (!found) {
      return NextResponse.json({ received: true, ignored: "order_not_found" });
    }

    try {
      const result = await reconcileProductionOrder({
        store,
        user: found.user,
        order: found.order,
      });
      return NextResponse.json({
        received: true,
        orderId: result.order.orderId,
        status: result.order.status,
        activitySynced: result.activitySynced,
      });
    } catch (err) {
      console.error("[webhooks/gaian] reconciliation error:", err);
      return NextResponse.json(
        { error: "Temporary reconciliation error; please retry." },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ received: true, eventType });
}
