import { describe, expect, it } from "vitest";
import { BahtFlowDatabase } from "@/lib/db/sqlite-store";

describe("SQLite Production-Readiness Order & User Store", () => {
  it("enforces idempotent order creation and strict environment separation", () => {
    const db = new BahtFlowDatabase(":memory:");
    const user = db.resolveOrCreateUserForSession("sess_1");

    const first = db.createOrderIdempotent({
      userId: user.id,
      idempotencyKey: "idem_abc_123",
      environment: "testnet",
      provider: "gaian-sandbox",
      recipientName: "SOMCHAI",
      maskedIdentifier: "PromptPay ID · ••••2345",
      qrHash: "hmac_hash_1",
      amountThb: 30,
      settlementUsdc: 0.99,
      feeUsdc: 0.1,
      fxRate: 33.8,
    });
    expect(first.created).toBe(true);
    expect(first.order.status).toBe("SUBMITTING");

    // Duplicate submission with same idempotencyKey returns existing order without creating a second
    const dup = db.createOrderIdempotent({
      userId: user.id,
      idempotencyKey: "idem_abc_123",
      environment: "testnet",
      provider: "gaian-sandbox",
      recipientName: "SOMCHAI",
      maskedIdentifier: "PromptPay ID · ••••2345",
      qrHash: "hmac_hash_1",
      amountThb: 30,
      settlementUsdc: 0.99,
      feeUsdc: 0.1,
      fxRate: 33.8,
    });
    expect(dup.created).toBe(false);
    expect(dup.order.orderId).toBe(first.order.orderId);

    // Strict separation: demo environment cannot see testnet orders
    expect(db.listOrders(user.id, "demo")).toHaveLength(0);
    expect(db.listOrders(user.id, "testnet")).toHaveLength(1);
    db.close();
  });

  it("tracks pending recovery, refund-needed transitions, and cross-session email account linking", () => {
    const db = new BahtFlowDatabase(":memory:");
    const u1 = db.resolveOrCreateUserForSession("sess_desktop");
    const linked = db.linkAccountToSession({
      sessionId: "sess_desktop",
      email: "founder@bahtflow.app",
      walletAddress: "45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF",
      authProvider: "coinbase-cdp",
    });
    expect(linked.id).toBe(u1.id);

    const { order } = db.createOrderIdempotent({
      userId: u1.id,
      idempotencyKey: "idem_refund_1",
      environment: "testnet",
      provider: "gaian-sandbox",
      recipientName: "SILOM CAFE",
      maskedIdentifier: "Biller · ••••0101",
      qrHash: "hmac_hash_2",
      amountThb: 120,
      settlementUsdc: 3.65,
      feeUsdc: 0.18,
      fxRate: 33.8,
    });

    const onchain = db.transitionOrder({
      orderId: order.orderId,
      userId: u1.id,
      toStatus: "ONCHAIN_CONFIRMED",
      onChainTxSig: "5abcTxSig",
      note: "Candide Kora confirmed",
    });
    expect(onchain.status).toBe("ONCHAIN_CONFIRMED");

    // Simulate downstream PromptPay failure after on-chain debit -> automatically flags refund needed
    const refundNeeded = db.transitionOrder({
      orderId: order.orderId,
      userId: u1.id,
      toStatus: "FAILED_ONCHAIN_REFUND_NEEDED",
      errorMessage: "PromptPay bank timeout",
      note: "Requires manual or automated USDC refund",
    });
    expect(refundNeeded.refundStatus).toBe("PENDING_MANUAL");

    // New mobile session logs in with same email -> inherits pending recovery order
    const uMobile = db.linkAccountToSession({
      sessionId: "sess_mobile",
      email: "founder@bahtflow.app",
    });
    expect(uMobile.id).toBe(u1.id);
    const pending = db.listPendingRecoveryOrders(uMobile.id, "testnet");
    expect(pending).toHaveLength(1);
    expect(pending[0].orderId).toBe(order.orderId);

    // Complete refund with tx signature
    const refunded = db.transitionOrder({
      orderId: order.orderId,
      userId: uMobile.id,
      toStatus: "REFUNDED",
      refundStatus: "REFUNDED",
      refundTxSig: "5refundTxSig",
      note: "Manual Gaian ops refund verified",
    });
    expect(refunded.refundStatus).toBe("REFUNDED");
    expect(refunded.refundTxSig).toBe("5refundTxSig");
    expect(db.listPendingRecoveryOrders(uMobile.id, "testnet")).toHaveLength(0);
    expect(db.listReconciliationEvents(order.orderId)).toHaveLength(4);
    db.close();
  });

  it("enforces account ownership isolation and concurrent idempotency", async () => {
    const db = new BahtFlowDatabase(":memory:");
    const userA = db.resolveOrCreateUserForSession("sess_user_a");
    const userB = db.resolveOrCreateUserForSession("sess_user_b");

    // Concurrent duplicate order creation attempts with identical idempotency key
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        Promise.resolve(
          db.createOrderIdempotent({
            userId: userA.id,
            idempotencyKey: "idem_concurrent_1",
            environment: "production",
            provider: "gaian-production",
            recipientName: "BANGKOK SHOP",
            maskedIdentifier: "PromptPay ID · ••••9999",
            qrHash: "hmac_hash_conc",
            amountThb: 100,
            settlementUsdc: 3.12,
            feeUsdc: 0.25,
            fxRate: 33.8,
          })
        )
      )
    );

    const createdCount = results.filter((r) => r.created).length;
    expect(createdCount).toBe(1);
    const orderId = results[0].order.orderId;

    // User B cannot see or mutate User A's order
    expect(db.listOrders(userB.id, "production")).toHaveLength(0);
    expect(() =>
      db.transitionOrder({
        orderId,
        userId: userB.id,
        toStatus: "MERCHANT_SETTLED",
      })
    ).toThrow(/Order not found for current user/i);

    db.close();
  });
});
