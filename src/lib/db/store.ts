import crypto from "crypto";
import {
  getBahtFlowDb,
  type AppEnvironment,
  type OrderStatus,
  type PersistentUser,
  type ReconciliationEvent,
  type RefundStatus,
  type ServerPaymentOrder,
} from "./sqlite-store";
import {
  createEmptyProductionActivityState,
  getSessionActivity,
  saveSessionActivity,
  type SessionActivityState,
} from "../activity-store";

export type StoreBackend = "supabase" | "sqlite";

export interface CreateOrderInput {
  userId: string;
  idempotencyKey: string;
  environment: AppEnvironment;
  provider: string;
  providerOrderId?: string | null;
  walletAddress?: string | null;
  recipientName: string;
  maskedIdentifier: string;
  qrHash: string;
  amountThb: number;
  settlementUsdc: number;
  feeUsdc: number;
  fxRate: number;
  status?: OrderStatus;
  tenantAllowanceUsd?: number | null;
}

export interface TransitionOrderInput {
  orderId: string;
  userId: string;
  toStatus: OrderStatus;
  providerOrderId?: string | null;
  onChainTxSig?: string | null;
  refundStatus?: RefundStatus;
  refundTxSig?: string | null;
  errorMessage?: string | null;
  note?: string;
}

export interface LinkAccountInput {
  sessionId: string;
  email?: string | null;
  walletAddress?: string | null;
  authProvider?: string | null;
  rebindByVerifiedWallet?: boolean;
}

export interface BahtFlowStore {
  readonly backend: StoreBackend;
  resolveOrCreateUserForSession(sessionId: string): Promise<PersistentUser>;
  setGaianProdUserId(userId: string, gaianProdUserId: string): Promise<void>;
  linkAccountToSession(params: LinkAccountInput): Promise<PersistentUser>;
  consumeNonce(nonce: string, expiresAtMs: number): Promise<boolean>;
  createOrderIdempotent(input: CreateOrderInput): Promise<{ created: boolean; order: ServerPaymentOrder }>;
  transitionOrder(params: TransitionOrderInput): Promise<ServerPaymentOrder>;
  getOrderByProviderOrderId(userId: string, providerOrderId: string): Promise<ServerPaymentOrder | null>;
  findOrderByProviderOrderIdAnyUser(
    providerOrderId: string
  ): Promise<{ order: ServerPaymentOrder; user: PersistentUser } | null>;
  listOrders(userId: string, environment: AppEnvironment): Promise<ServerPaymentOrder[]>;
  listPendingRecoveryOrders(userId: string, environment: AppEnvironment): Promise<ServerPaymentOrder[]>;
  getUserDailyProductionVolumeThb(userId: string, sinceMs: number): Promise<number>;
  getGlobalProductionVolumeUsd(): Promise<number>;
  listReconciliationEvents(orderId: string): Promise<ReconciliationEvent[]>;
  getActivityState(userId: string, legacySessionId?: string): Promise<SessionActivityState>;
  saveActivityState(userId: string, state: SessionActivityState, legacySessionId?: string): Promise<void>;
  consumeSharedBudget(
    bucket: string,
    limit: number,
    windowMs: number
  ): Promise<{ allowed: boolean; used: number; limit: number }>;
}

const VOLUME_COUNTED_STATUSES = new Set<OrderStatus>([
  "SUBMITTING",
  "ONCHAIN_CONFIRMED",
  "SETTLING",
  "MERCHANT_SETTLED",
  "FAILED_ONCHAIN_REFUND_NEEDED",
]);

function getSupabaseConfig(env: Record<string, string | undefined> = process.env): {
  url: string;
  serviceRoleKey: string;
} | null {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

export function isSupabaseConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return getSupabaseConfig(env) !== null;
}

function rowToUser(row: Record<string, unknown>): PersistentUser {
  return {
    id: String(row.id),
    email: row.email ? String(row.email) : null,
    walletAddress: row.wallet_address ? String(row.wallet_address) : null,
    authProvider: row.auth_provider ? String(row.auth_provider) : null,
    gaianProdUserId: row.gaian_prod_user_id ? String(row.gaian_prod_user_id) : null,
    createdAt: Number(row.created_at),
    lastSeenAt: Number(row.last_seen_at),
  };
}

function rowToOrder(row: Record<string, unknown>): ServerPaymentOrder {
  return {
    orderId: String(row.order_id),
    userId: String(row.user_id),
    idempotencyKey: String(row.idempotency_key),
    environment: row.environment as AppEnvironment,
    provider: String(row.provider),
    providerOrderId: row.provider_order_id ? String(row.provider_order_id) : null,
    recipientName: String(row.recipient_name),
    maskedIdentifier: String(row.masked_identifier),
    qrHash: String(row.qr_hash),
    amountThb: Number(row.amount_thb),
    settlementUsdc: Number(row.settlement_usdc),
    feeUsdc: Number(row.fee_usdc),
    fxRate: Number(row.fx_rate),
    status: row.status as OrderStatus,
    onChainTxSig: row.onchain_tx_sig ? String(row.onchain_tx_sig) : null,
    refundStatus: (row.refund_status ? String(row.refund_status) : "NONE") as RefundStatus,
    refundTxSig: row.refund_tx_sig ? String(row.refund_tx_sig) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

/**
 * Supabase PostgREST implementation (zero external npm dependencies).
 * Works across Vercel serverless regions and cold starts.
 */
export class SupabaseBahtFlowStore implements BahtFlowStore {
  readonly backend: StoreBackend = "supabase";
  private readonly url: string;
  private readonly key: string;

  constructor(url: string, serviceRoleKey: string) {
    this.url = url.replace(/\/+$/, "");
    this.key = serviceRoleKey;
  }

  private async rest<T>(
    pathAndQuery: string,
    init?: {
      method?: "GET" | "POST" | "PATCH" | "DELETE";
      body?: unknown;
      prefer?: string;
    }
  ): Promise<{ status: number; data: T | null; errorText?: string }> {
    const headers: Record<string, string> = {
      apikey: this.key,
      Authorization: `Bearer ${this.key}`,
      "Content-Type": "application/json",
    };
    if (init?.prefer) headers.Prefer = init.prefer;

    const res = await fetch(`${this.url}/rest/v1/${pathAndQuery}`, {
      method: init?.method ?? "GET",
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });

    const text = await res.text();
    if (!res.ok) {
      return { status: res.status, data: null, errorText: text };
    }
    if (!text) return { status: res.status, data: null };
    try {
      return { status: res.status, data: JSON.parse(text) as T };
    } catch {
      return { status: res.status, data: null };
    }
  }

  async resolveOrCreateUserForSession(sessionId: string): Promise<PersistentUser> {
    const now = Date.now();
    const sessRes = await this.rest<Array<{ user_id: string; expires_at: number }>>(
      `auth_sessions?session_id=eq.${encodeURIComponent(sessionId)}&expires_at=gt.${now}&select=user_id,expires_at&limit=1`
    );
    const existingSession = sessRes.data?.[0];

    if (existingSession?.user_id) {
      const userRes = await this.rest<Array<Record<string, unknown>>>(
        `users?id=eq.${encodeURIComponent(existingSession.user_id)}&select=*&limit=1`
      );
      const userRow = userRes.data?.[0];
      if (userRow) {
        // Sliding session expiration (30 days) + last_seen_at refresh (best-effort)
        const nextExpires = now + 30 * 24 * 60 * 60 * 1000;
        void this.rest(`users?id=eq.${encodeURIComponent(existingSession.user_id)}`, {
          method: "PATCH",
          body: { last_seen_at: now },
        });
        void this.rest(`auth_sessions?session_id=eq.${encodeURIComponent(sessionId)}`, {
          method: "PATCH",
          body: { expires_at: nextExpires },
        });
        return { ...rowToUser(userRow), lastSeenAt: now };
      }
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const expiresAt = now + 30 * 24 * 60 * 60 * 1000;

    const insUser = await this.rest("users", {
      method: "POST",
      body: {
        id: userId,
        email: null,
        wallet_address: null,
        auth_provider: null,
        gaian_prod_user_id: null,
        created_at: now,
        last_seen_at: now,
      },
      prefer: "return=minimal",
    });
    if (insUser.errorText) {
      throw new Error(`Supabase user create failed: ${insUser.errorText}`);
    }

    const insSess = await this.rest("auth_sessions?on_conflict=session_id", {
      method: "POST",
      body: {
        session_id: sessionId,
        user_id: userId,
        created_at: now,
        expires_at: expiresAt,
      },
      prefer: "resolution=merge-duplicates,return=minimal",
    });
    if (insSess.errorText) {
      throw new Error(`Supabase session create failed: ${insSess.errorText}`);
    }

    return {
      id: userId,
      email: null,
      walletAddress: null,
      authProvider: null,
      gaianProdUserId: null,
      createdAt: now,
      lastSeenAt: now,
    };
  }

  async setGaianProdUserId(userId: string, gaianProdUserId: string): Promise<void> {
    const res = await this.rest(`users?id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: { gaian_prod_user_id: gaianProdUserId, last_seen_at: Date.now() },
      prefer: "return=minimal",
    });
    if (res.errorText) {
      throw new Error(`Supabase setGaianProdUserId failed: ${res.errorText}`);
    }
  }

  async linkAccountToSession(params: LinkAccountInput): Promise<PersistentUser> {
    const current = await this.resolveOrCreateUserForSession(params.sessionId);
    const now = Date.now();
    const cleanEmail = params.email?.trim().toLowerCase() || null;

    // 1. Re-bind session if an existing persistent user already owns this email
    if (cleanEmail) {
      const byEmail = await this.rest<Array<Record<string, unknown>>>(
        `users?email=eq.${encodeURIComponent(cleanEmail)}&select=*&limit=1`
      );
      const existing = byEmail.data?.[0];
      if (existing && String(existing.id) !== current.id) {
        const targetId = String(existing.id);
        await this.rest(`auth_sessions?session_id=eq.${encodeURIComponent(params.sessionId)}`, {
          method: "PATCH",
          body: { user_id: targetId, expires_at: now + 30 * 24 * 60 * 60 * 1000 },
        });
        const patch: Record<string, unknown> = { last_seen_at: now };
        if (params.walletAddress) patch.wallet_address = params.walletAddress;
        if (params.authProvider) patch.auth_provider = params.authProvider;
        await this.rest(`users?id=eq.${encodeURIComponent(targetId)}`, {
          method: "PATCH",
          body: patch,
        });
        return {
          ...rowToUser(existing),
          email: cleanEmail,
          walletAddress: params.walletAddress ?? (existing.wallet_address ? String(existing.wallet_address) : null),
          authProvider: params.authProvider ?? (existing.auth_provider ? String(existing.auth_provider) : null),
          lastSeenAt: now,
        };
      }
    }

    // 2. Re-bind session if an existing persistent user already verified this exact wallet address
    //    (preserves KYC link, order history, and Activity across browser restarts/new devices)
    if (params.rebindByVerifiedWallet && params.walletAddress) {
      const byWallet = await this.rest<Array<Record<string, unknown>>>(
        `users?wallet_address=eq.${encodeURIComponent(params.walletAddress)}&select=*&order=last_seen_at.desc&limit=1`
      );
      const existing = byWallet.data?.[0];
      if (existing && String(existing.id) !== current.id) {
        const targetId = String(existing.id);
        await this.rest(`auth_sessions?session_id=eq.${encodeURIComponent(params.sessionId)}`, {
          method: "PATCH",
          body: { user_id: targetId, expires_at: now + 30 * 24 * 60 * 60 * 1000 },
        });
        const patch: Record<string, unknown> = { last_seen_at: now };
        if (params.authProvider) patch.auth_provider = params.authProvider;
        if (cleanEmail && !existing.email) patch.email = cleanEmail;
        await this.rest(`users?id=eq.${encodeURIComponent(targetId)}`, {
          method: "PATCH",
          body: patch,
        });
        return {
          ...rowToUser(existing),
          email: (existing.email ? String(existing.email) : null) ?? cleanEmail,
          walletAddress: params.walletAddress,
          authProvider: params.authProvider ?? (existing.auth_provider ? String(existing.auth_provider) : null),
          lastSeenAt: now,
        };
      }
    }

    const patch: Record<string, unknown> = { last_seen_at: now };
    if (cleanEmail) patch.email = cleanEmail;
    if (params.walletAddress) patch.wallet_address = params.walletAddress;
    if (params.authProvider) patch.auth_provider = params.authProvider;

    await this.rest(`users?id=eq.${encodeURIComponent(current.id)}`, {
      method: "PATCH",
      body: patch,
    });

    return {
      ...current,
      email: cleanEmail ?? current.email,
      walletAddress: params.walletAddress ?? current.walletAddress,
      authProvider: params.authProvider ?? current.authProvider,
      lastSeenAt: now,
    };
  }

  async consumeNonce(nonce: string, expiresAtMs: number): Promise<boolean> {
    const res = await this.rest("used_nonces", {
      method: "POST",
      body: { nonce, expires_at: expiresAtMs },
      prefer: "return=minimal",
    });
    if (res.status === 409) return false;
    if (res.errorText) {
      // Unique violation in PostgREST returns 409; any other error should fail closed
      if (res.errorText.includes("23505")) return false;
      throw new Error(`Supabase nonce consume failed: ${res.errorText}`);
    }
    return true;
  }

  async consumeSharedBudget(
    bucket: string,
    limit: number,
    windowMs: number
  ): Promise<{ allowed: boolean; used: number; limit: number }> {
    const res = await this.rest<{ allowed: boolean; used: number; limit: number }>(
      "rpc/consume_api_budget",
      {
        method: "POST",
        body: {
          p_bucket: bucket,
          p_limit: limit,
          p_now: Date.now(),
          p_window_ms: windowMs,
        },
      }
    );
    if (res.errorText || !res.data) {
      throw new Error(`Supabase shared budget check failed: ${res.errorText || "empty response"}`);
    }
    return res.data;
  }

  async createOrderIdempotent(
    input: CreateOrderInput
  ): Promise<{ created: boolean; order: ServerPaymentOrder }> {
    const now = Date.now();
    const orderId = `ord_${crypto.randomBytes(8).toString("hex")}`;
    const status = input.status ?? "SUBMITTING";

    // Use atomic Postgres RPC (pg_advisory_xact_lock) for production orders so concurrent users
    // cannot race past the shared tenant-wide allowance or per-user concurrency constraint.
    if (input.environment === "production") {
      const rpcRes = await this.rest<{ created: boolean; order: Record<string, unknown> }>(
        "rpc/create_production_order_atomic",
        {
          method: "POST",
          body: {
            p_order_id: orderId,
            p_user_id: input.userId,
            p_idempotency_key: input.idempotencyKey,
            p_environment: input.environment,
            p_provider: input.provider,
            p_provider_order_id: input.providerOrderId ?? null,
            p_wallet_address: input.walletAddress ?? null,
            p_recipient_name: input.recipientName,
            p_masked_identifier: input.maskedIdentifier,
            p_qr_hash: input.qrHash,
            p_amount_thb: input.amountThb,
            p_settlement_usdc: input.settlementUsdc,
            p_fee_usdc: input.feeUsdc,
            p_fx_rate: input.fxRate,
            p_status: status,
            p_now: now,
            p_tenant_allowance_usd: input.tenantAllowanceUsd ?? null,
          },
        }
      );

      if (rpcRes.errorText) {
        if (rpcRes.errorText.includes("idx_one_active_prod_order_per_user")) {
          throw new Error(
            "An active production payment is already in progress for this account (atomic concurrency guard)."
          );
        }
        if (rpcRes.errorText.includes("TENANT_ALLOWANCE_EXCEEDED")) {
          throw new Error(
            "Platform shared allowance limit reached (including pending payments). Please try again shortly."
          );
        }
        throw new Error(`Supabase atomic order creation failed: ${rpcRes.errorText}`);
      }
      if (!rpcRes.data?.order) {
        throw new Error("Supabase atomic order creation returned empty response.");
      }
      return {
        created: Boolean(rpcRes.data.created),
        order: rowToOrder(rpcRes.data.order),
      };
    }

    const existingRes = await this.rest<Array<Record<string, unknown>>>(
      `payment_orders?idempotency_key=eq.${encodeURIComponent(input.idempotencyKey)}&select=*&limit=1`
    );
    if (existingRes.data?.[0]) {
      return { created: false, order: rowToOrder(existingRes.data[0]) };
    }

    const ins = await this.rest<Array<Record<string, unknown>>>("payment_orders", {
      method: "POST",
      body: {
        order_id: orderId,
        user_id: input.userId,
        idempotency_key: input.idempotencyKey,
        environment: input.environment,
        provider: input.provider,
        provider_order_id: input.providerOrderId ?? null,
        wallet_address: input.walletAddress ?? null,
        recipient_name: input.recipientName,
        masked_identifier: input.maskedIdentifier,
        qr_hash: input.qrHash,
        amount_thb: input.amountThb,
        settlement_usdc: input.settlementUsdc,
        fee_usdc: input.feeUsdc,
        fx_rate: input.fxRate,
        status,
        onchain_tx_sig: null,
        refund_status: "NONE",
        refund_tx_sig: null,
        error_message: null,
        created_at: now,
        updated_at: now,
      },
      prefer: "return=representation",
    });

    if (ins.status === 409 || ins.errorText?.includes("23505")) {
      const retry = await this.rest<Array<Record<string, unknown>>>(
        `payment_orders?idempotency_key=eq.${encodeURIComponent(input.idempotencyKey)}&select=*&limit=1`
      );
      if (retry.data?.[0]) {
        return { created: false, order: rowToOrder(retry.data[0]) };
      }
      if (ins.errorText?.includes("idx_one_active_prod_order_per_user")) {
        throw new Error(
          "An active production payment is already in progress for this account (atomic concurrency guard)."
        );
      }
    }
    if (ins.errorText || !ins.data?.[0]) {
      throw new Error(`Supabase createOrderIdempotent failed: ${ins.errorText || "empty response"}`);
    }

    await this.rest("reconciliation_events", {
      method: "POST",
      body: {
        id: `evt_${crypto.randomBytes(6).toString("hex")}`,
        order_id: orderId,
        from_status: null,
        to_status: status,
        note: "Order created",
        created_at: now,
      },
      prefer: "return=minimal",
    });

    return { created: true, order: rowToOrder(ins.data[0]) };
  }

  async transitionOrder(params: TransitionOrderInput): Promise<ServerPaymentOrder> {
    const existingRes = await this.rest<Array<Record<string, unknown>>>(
      `payment_orders?order_id=eq.${encodeURIComponent(params.orderId)}&user_id=eq.${encodeURIComponent(params.userId)}&select=*&limit=1`
    );
    const existing = existingRes.data?.[0];
    if (!existing) {
      throw new Error("Order not found for current user.");
    }

    const now = Date.now();
    const prevStatus = String(existing.status);
    const resolvedRefundStatus: RefundStatus =
      params.refundStatus ??
      (params.toStatus === "FAILED_ONCHAIN_REFUND_NEEDED"
        ? "PENDING_MANUAL"
        : params.toStatus === "REFUNDED"
          ? "REFUNDED"
          : (String(existing.refund_status) as RefundStatus));

    const patch: Record<string, unknown> = {
      status: params.toStatus,
      refund_status: resolvedRefundStatus,
      updated_at: now,
    };
    if (params.providerOrderId) patch.provider_order_id = params.providerOrderId;
    if (params.onChainTxSig) patch.onchain_tx_sig = params.onChainTxSig;
    if (params.refundTxSig) patch.refund_tx_sig = params.refundTxSig;
    if (params.errorMessage !== undefined && params.errorMessage !== null) {
      patch.error_message = params.errorMessage;
    }

    const upd = await this.rest<Array<Record<string, unknown>>>(
      `payment_orders?order_id=eq.${encodeURIComponent(params.orderId)}&user_id=eq.${encodeURIComponent(params.userId)}`,
      {
        method: "PATCH",
        body: patch,
        prefer: "return=representation",
      }
    );
    if (upd.errorText || !upd.data?.[0]) {
      throw new Error(`Supabase transitionOrder failed: ${upd.errorText || "empty response"}`);
    }

    await this.rest("reconciliation_events", {
      method: "POST",
      body: {
        id: `evt_${crypto.randomBytes(6).toString("hex")}`,
        order_id: params.orderId,
        from_status: prevStatus,
        to_status: params.toStatus,
        note: params.note ?? null,
        created_at: now,
      },
      prefer: "return=minimal",
    });

    return rowToOrder(upd.data[0]);
  }

  async getOrderByProviderOrderId(
    userId: string,
    providerOrderId: string
  ): Promise<ServerPaymentOrder | null> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      `payment_orders?user_id=eq.${encodeURIComponent(userId)}&provider_order_id=eq.${encodeURIComponent(providerOrderId)}&select=*&limit=1`
    );
    return res.data?.[0] ? rowToOrder(res.data[0]) : null;
  }

  async findOrderByProviderOrderIdAnyUser(
    providerOrderId: string
  ): Promise<{ order: ServerPaymentOrder; user: PersistentUser } | null> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      `payment_orders?provider_order_id=eq.${encodeURIComponent(providerOrderId)}&select=*&limit=1`
    );
    const orderRow = res.data?.[0];
    if (!orderRow) return null;
    const order = rowToOrder(orderRow);
    const uRes = await this.rest<Array<Record<string, unknown>>>(
      `users?id=eq.${encodeURIComponent(order.userId)}&select=*&limit=1`
    );
    if (!uRes.data?.[0]) return null;
    return { order, user: rowToUser(uRes.data[0]) };
  }

  async listOrders(userId: string, environment: AppEnvironment): Promise<ServerPaymentOrder[]> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      `payment_orders?user_id=eq.${encodeURIComponent(userId)}&environment=eq.${encodeURIComponent(environment)}&select=*&order=created_at.desc&limit=50`
    );
    return (res.data ?? []).map(rowToOrder);
  }

  async listPendingRecoveryOrders(
    userId: string,
    environment: AppEnvironment
  ): Promise<ServerPaymentOrder[]> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      `payment_orders?user_id=eq.${encodeURIComponent(userId)}&environment=eq.${encodeURIComponent(environment)}&status=in.(SUBMITTING,ONCHAIN_CONFIRMED,SETTLING,FAILED_ONCHAIN_REFUND_NEEDED)&select=*&order=created_at.desc`
    );
    return (res.data ?? []).map(rowToOrder);
  }

  async getUserDailyProductionVolumeThb(userId: string, sinceMs: number): Promise<number> {
    const res = await this.rest<Array<{ amount_thb: number; status: OrderStatus }>>(
      `payment_orders?user_id=eq.${encodeURIComponent(userId)}&environment=eq.production&created_at=gte.${sinceMs}&select=amount_thb,status`
    );
    return (res.data ?? []).reduce(
      (sum, r) => (VOLUME_COUNTED_STATUSES.has(r.status) ? sum + Number(r.amount_thb || 0) : sum),
      0
    );
  }

  async getGlobalProductionVolumeUsd(): Promise<number> {
    const res = await this.rest<Array<{ settlement_usdc: number; status: OrderStatus }>>(
      `payment_orders?environment=eq.production&select=settlement_usdc,status`
    );
    return (res.data ?? []).reduce(
      (sum, r) => (VOLUME_COUNTED_STATUSES.has(r.status) ? sum + Number(r.settlement_usdc || 0) : sum),
      0
    );
  }

  async listReconciliationEvents(orderId: string): Promise<ReconciliationEvent[]> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      `reconciliation_events?order_id=eq.${encodeURIComponent(orderId)}&select=*&order=created_at.asc`
    );
    return (res.data ?? []).map((r) => ({
      id: String(r.id),
      orderId: String(r.order_id),
      fromStatus: r.from_status ? String(r.from_status) : null,
      toStatus: String(r.to_status),
      note: r.note ? String(r.note) : null,
      createdAt: Number(r.created_at),
    }));
  }

  async getActivityState(userId: string): Promise<SessionActivityState> {
    const res = await this.rest<Array<{ state_json: SessionActivityState }>>(
      `user_activity_states?user_id=eq.${encodeURIComponent(userId)}&select=state_json&limit=1`
    );
    if (res.data?.[0]?.state_json) {
      return res.data[0].state_json;
    }
    const fresh = createEmptyProductionActivityState();
    await this.saveActivityState(userId, fresh);
    return fresh;
  }

  async saveActivityState(userId: string, state: SessionActivityState): Promise<void> {
    await this.rest("user_activity_states?on_conflict=user_id", {
      method: "POST",
      body: {
        user_id: userId,
        state_json: state,
        updated_at: Date.now(),
      },
      prefer: "resolution=merge-duplicates,return=minimal",
    });
  }
}

/**
 * Local SQLite + JSON fallback for local development when Supabase env vars are not set.
 */
class SqliteBahtFlowStore implements BahtFlowStore {
  readonly backend: StoreBackend = "sqlite";
  private readonly nonces = new Map<string, number>();
  private readonly budgets = new Map<string, { used: number; expiresAt: number }>();

  async resolveOrCreateUserForSession(sessionId: string): Promise<PersistentUser> {
    return getBahtFlowDb().resolveOrCreateUserForSession(sessionId);
  }

  async setGaianProdUserId(userId: string, gaianProdUserId: string): Promise<void> {
    getBahtFlowDb().setGaianProdUserId(userId, gaianProdUserId);
  }

  async linkAccountToSession(params: LinkAccountInput): Promise<PersistentUser> {
    return getBahtFlowDb().linkAccountToSession(params);
  }

  async consumeNonce(nonce: string, expiresAtMs: number): Promise<boolean> {
    const now = Date.now();
    if (this.nonces.size > 5000) {
      for (const [k, exp] of this.nonces) {
        if (exp <= now) this.nonces.delete(k);
      }
    }
    if (this.nonces.has(nonce)) return false;
    this.nonces.set(nonce, expiresAtMs);
    return true;
  }

  async createOrderIdempotent(
    input: CreateOrderInput
  ): Promise<{ created: boolean; order: ServerPaymentOrder }> {
    return getBahtFlowDb().createOrderIdempotent(input);
  }

  async transitionOrder(params: TransitionOrderInput): Promise<ServerPaymentOrder> {
    return getBahtFlowDb().transitionOrder(params);
  }

  async getOrderByProviderOrderId(
    userId: string,
    providerOrderId: string
  ): Promise<ServerPaymentOrder | null> {
    const orders = getBahtFlowDb().listOrders(userId, "production");
    return orders.find((o) => o.providerOrderId === providerOrderId) ?? null;
  }

  async findOrderByProviderOrderIdAnyUser(
    providerOrderId: string
  ): Promise<{ order: ServerPaymentOrder; user: PersistentUser } | null> {
    return getBahtFlowDb().findOrderByProviderOrderIdAnyUser(providerOrderId);
  }

  async listOrders(userId: string, environment: AppEnvironment): Promise<ServerPaymentOrder[]> {
    return getBahtFlowDb().listOrders(userId, environment);
  }

  async listPendingRecoveryOrders(
    userId: string,
    environment: AppEnvironment
  ): Promise<ServerPaymentOrder[]> {
    return getBahtFlowDb().listPendingRecoveryOrders(userId, environment);
  }

  async getUserDailyProductionVolumeThb(userId: string, sinceMs: number): Promise<number> {
    const orders = getBahtFlowDb().listOrders(userId, "production");
    return orders.reduce(
      (sum, o) =>
        o.createdAt >= sinceMs && VOLUME_COUNTED_STATUSES.has(o.status)
          ? sum + Number(o.amountThb || 0)
          : sum,
      0
    );
  }

  async getGlobalProductionVolumeUsd(): Promise<number> {
    return getBahtFlowDb().getGlobalProductionVolumeUsd();
  }

  async listReconciliationEvents(orderId: string): Promise<ReconciliationEvent[]> {
    return getBahtFlowDb().listReconciliationEvents(orderId);
  }

  async getActivityState(_userId: string, legacySessionId?: string): Promise<SessionActivityState> {
    return getSessionActivity(legacySessionId || _userId);
  }

  async saveActivityState(
    _userId: string,
    state: SessionActivityState,
    legacySessionId?: string
  ): Promise<void> {
    saveSessionActivity(legacySessionId || _userId, state);
  }

  async consumeSharedBudget(
    bucket: string,
    limit: number,
    windowMs: number
  ): Promise<{ allowed: boolean; used: number; limit: number }> {
    const now = Date.now();
    const cur = this.budgets.get(bucket);
    if (!cur || cur.expiresAt <= now) {
      const allowed = limit > 0;
      this.budgets.set(bucket, { used: allowed ? 1 : 0, expiresAt: now + windowMs });
      return { allowed, used: allowed ? 1 : 0, limit };
    }
    if (cur.used < limit) {
      cur.used += 1;
      return { allowed: true, used: cur.used, limit };
    }
    return { allowed: false, used: cur.used, limit };
  }
}

let cachedStore: BahtFlowStore | null = null;
let cachedKey = "";

export function getBahtFlowStore(env: Record<string, string | undefined> = process.env): BahtFlowStore {
  const supa = getSupabaseConfig(env);
  const key = supa ? `supabase:${supa.url}` : "sqlite";
  if (cachedStore && cachedKey === key) return cachedStore;
  cachedKey = key;
  cachedStore = supa ? new SupabaseBahtFlowStore(supa.url, supa.serviceRoleKey) : new SqliteBahtFlowStore();
  return cachedStore;
}
