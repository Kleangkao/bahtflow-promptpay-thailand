import { Connection } from "@solana/web3.js";
import type { BahtFlowStore } from "@/lib/db/store";
import type { PersistentUser, ServerPaymentOrder } from "@/lib/db/sqlite-store";
import { createGaianReadOnlyProductionClient } from "@/lib/providers/gaian-production";
import type { ImmutablePaymentRecord } from "@/lib/activity-store";

const MAINNET_RPC_URL =
  process.env.SOLANA_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com";

export interface ReconcileResult {
  order: ServerPaymentOrder;
  gaianStatus?: number;
  gaianStatusLabel?: string;
  activitySynced: boolean;
  changed: boolean;
}

function formatActivityTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "Just now";
  }
}

async function ensureSettledActivityRecord(params: {
  store: BahtFlowStore;
  user: PersistentUser;
  order: ServerPaymentOrder;
  sessionId?: string;
}): Promise<boolean> {
  const { store, user, order, sessionId } = params;
  const state = await store.getActivityState(user.id, sessionId);
  const ref = (order.providerOrderId || order.orderId).slice(0, 8).toUpperCase();
  const alreadyExists = state.records.some(
    (r) =>
      r.ref === ref ||
      (order.onChainTxSig && r.onChainTxSig === order.onChainTxSig) ||
      r.id === `prod-${order.orderId}`
  );
  if (alreadyExists) return false;

  const created: ImmutablePaymentRecord = {
    id: `prod-${order.orderId}`,
    emoji: "🏪",
    providerRecipientName: order.recipientName,
    identifierLabel: order.maskedIdentifier,
    matchKey: null,
    rememberEligible: false,
    amountThb: order.amountThb,
    feeUsd: order.feeUsdc,
    amountUsd: order.settlementUsdc,
    time: formatActivityTime(order.updatedAt || Date.now()),
    createdAt: order.createdAt || Date.now(),
    status: "Paid",
    ref,
    kind: "pay",
    isSimulated: false,
    networkScope: "mainnet",
    onChainTxSig: order.onChainTxSig ?? undefined,
    walletAddress: user.walletAddress ?? undefined,
  };

  state.records = [created, ...state.records];
  await store.saveActivityState(user.id, state, sessionId);
  return true;
}

/**
 * Authoritatively reconciles a production order against Solana Mainnet and Gaian:
 *   - If onChainTxSig is confirmed on Solana while Gaian is still awaiting_deposit (1),
 *     automatically calls Gaian verifyOrder().
 *   - Transitions SQLite/Supabase order to SETTLING (4), MERCHANT_SETTLED (10),
 *     FAILED_ONCHAIN_REFUND_NEEDED (failed after on-chain tx), or EXPIRED / FAILED.
 *   - Automatically syncs settled payments into persistent user Activity.
 */
export async function reconcileProductionOrder(params: {
  store: BahtFlowStore;
  user: PersistentUser;
  order: ServerPaymentOrder;
  sessionId?: string;
}): Promise<ReconcileResult> {
  const { store, user, sessionId } = params;
  let order = params.order;

  if (order.environment !== "production" || !order.providerOrderId) {
    return { order, activitySynced: false, changed: false };
  }

  let client;
  try {
    client = createGaianReadOnlyProductionClient();
  } catch {
    return { order, activitySynced: false, changed: false };
  }

  let statusRes = await client.getOrderStatus({ orderId: order.providerOrderId });
  let gData = statusRes.data as {
    status?: number;
    statusLabel?: string;
    expiresAt?: string | number;
    transactionHash?: string;
  };
  let gStatus = Number(gData?.status ?? 0);
  let changed = false;

  // If Gaian is still awaiting_deposit (1) but we already have an on-chain tx signature,
  // verify Solana confirmation and trigger Gaian verifyOrder() automatically.
  if (gStatus === 1 && order.onChainTxSig) {
    try {
      const conn = new Connection(MAINNET_RPC_URL, "confirmed");
      const sigStatus = await conn.getSignatureStatuses([order.onChainTxSig], {
        searchTransactionHistory: true,
      });
      const st = sigStatus.value[0];
      if (st?.err) {
        order = await store.transitionOrder({
          orderId: order.orderId,
          userId: user.id,
          toStatus: "FAILED",
          errorMessage: "On-chain USDC transaction failed on Solana. No funds were transferred.",
          note: "Auto-reconciled: on-chain tx failed",
        });
        return {
          order,
          gaianStatus: gStatus,
          gaianStatusLabel: gData?.statusLabel,
          activitySynced: false,
          changed: true,
        };
      }
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
        try {
          await client.verifyOrder({
            orderId: order.providerOrderId,
            transactionHash: order.onChainTxSig,
          });
          statusRes = await client.getOrderStatus({ orderId: order.providerOrderId });
          gData = statusRes.data as typeof gData;
          gStatus = Number(gData?.status ?? gStatus);
        } catch {
          // Gaian may still be indexing; next poll will retry automatically
        }
      }
    } catch {
      // Transient RPC error; safe to retry on next poll
    }
  }

  // Completed (status 10) -> MERCHANT_SETTLED + sync Activity
  if (gStatus === 10) {
    if (order.status !== "MERCHANT_SETTLED") {
      order = await store.transitionOrder({
        orderId: order.orderId,
        userId: user.id,
        toStatus: "MERCHANT_SETTLED",
        note: "Auto-reconciled: Gaian status 10 (completed)",
      });
      changed = true;
    }
    const activitySynced = await ensureSettledActivityRecord({
      store,
      user,
      order,
      sessionId,
    });
    return {
      order,
      gaianStatus: gStatus,
      gaianStatusLabel: gData?.statusLabel || "completed",
      activitySynced,
      changed,
    };
  }

  // Processing / Verifying (status 2, 3, 4, 5) -> SETTLING
  if (gStatus >= 2 && gStatus <= 5) {
    if (order.status !== "SETTLING") {
      order = await store.transitionOrder({
        orderId: order.orderId,
        userId: user.id,
        toStatus: "SETTLING",
        note: `Auto-reconciled: Gaian status ${gStatus} (${gData?.statusLabel || "processing"})`,
      });
      changed = true;
    }
    return {
      order,
      gaianStatus: gStatus,
      gaianStatusLabel: gData?.statusLabel || "processing",
      activitySynced: false,
      changed,
    };
  }

  // Expired / Failed / Cancelled in Gaian (typically status >= 11 or negative/other terminal)
  const labelLower = (gData?.statusLabel || "").toLowerCase();
  const isTerminalFailure =
    gStatus >= 11 ||
    labelLower.includes("expire") ||
    labelLower.includes("fail") ||
    labelLower.includes("cancel");

  if (isTerminalFailure) {
    const targetStatus = order.onChainTxSig
      ? "FAILED_ONCHAIN_REFUND_NEEDED"
      : labelLower.includes("expire")
        ? "EXPIRED"
        : "FAILED";
    if (order.status !== targetStatus) {
      order = await store.transitionOrder({
        orderId: order.orderId,
        userId: user.id,
        toStatus: targetStatus,
        errorMessage: order.onChainTxSig
          ? `Gaian order ended with ${gData?.statusLabel || gStatus} after on-chain deposit. Flagged for refund.`
          : `Order ${gData?.statusLabel || "expired"} before any funds moved.`,
        note: `Auto-reconciled terminal Gaian status ${gStatus} (${gData?.statusLabel || "terminal"})`,
      });
      changed = true;
    }
    return {
      order,
      gaianStatus: gStatus,
      gaianStatusLabel: gData?.statusLabel,
      activitySynced: false,
      changed,
    };
  }

  return {
    order,
    gaianStatus: gStatus,
    gaianStatusLabel: gData?.statusLabel,
    activitySynced: false,
    changed,
  };
}
