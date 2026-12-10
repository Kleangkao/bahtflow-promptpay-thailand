import { GaianClient } from "@gaian-network/sdk";
import { isSupabaseConfigured, type StoreBackend } from "@/lib/db/store";

/**
 * Gaian Production Adapter & Open Public Mainnet Beta Safety Guards.
 *
 * SECURITY & LIMIT INVARIANTS:
 *   1. Emergency kill-switch: `PRODUCTION_PAYMENTS_ENABLED === "true"` required.
 *   2. `GAIAN_PROD_API_KEY` and `GAIAN_PROD_API_SECRET` must be configured.
 *   3. Open multi-user authorization: any public user with a server-verified wallet
 *      (`coinbase-cdp-verified` or `external-ed25519-verified`) and an approved
 *      Gaian Thailand (`TH`) KYC account may transact — no invitation codes or
 *      arbitrary app-level per-tx/daily business caps.
 *   4. Dynamic minimum: derived from Gaian's live `$1.65 USD` minimum floor and
 *      live USD/THB exchange rate (`Math.ceil(1.6501 * fxRate)`), never hardcoded.
 *   5. Shared tenant-wide allowance: tracks and atomically enforces Gaian's
 *      authorized tenant-wide allowance (`TENANT_SHARED_ALLOWANCE_USD`, default
 *      `5000` USD per live Production Portal) across all concurrent users including
 *      pending orders.
 *   6. Per-user & velocity caps (`$650/tx`, `$6,500/day`, `4 tx / 60s`) are
 *      governed directly by Gaian's authoritative API.
 */

export const GAIAN_MIN_USD = 1.65;
export const DEFAULT_FALLBACK_FX_RATE = 33.81;

export interface ProductionLimits {
  minUsd: number;
  minThb: number;
  /** Null unless explicitly overridden via PRODUCTION_MAX_THB; governed by Gaian ($650/tx). */
  maxThb: number | null;
  /** Null unless explicitly overridden via PRODUCTION_DAILY_USER_CAP_THB; governed by Gaian ($6,500/day). */
  dailyUserCapThb: number | null;
  /** Shared tenant-wide allowance across all concurrent users including pending orders. */
  globalCapUsd: number;
  maxSwapUsdc: number;
}

export interface ProductionReadinessStatus {
  productionEnabled: boolean;
  gaianProdConfigured: boolean;
  storageBackend: StoreBackend;
  minUsd: number;
  minThb: number;
  maxThb: number | null;
  /** Backwards-compatible alias for maxThb (null = provider-governed) */
  maxPilotThb: number | null;
  dailyUserCapThb: number | null;
  globalCapUsd: number;
  maxSwapUsdc: number;
  allowlistActive: boolean;
  blockers: string[];
}

export type EnvMap = Record<string, string | undefined>;

function parseOptionalPositiveNumber(raw: string | undefined): number | null {
  const parsed = Number.parseFloat(raw || "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function computeDynamicMinThb(fxRate: number): number {
  const safeRate = Number.isFinite(fxRate) && fxRate > 10 ? fxRate : DEFAULT_FALLBACK_FX_RATE;
  // Gaian Production enforces strictly > $1.65 USD base amount
  return Math.ceil((GAIAN_MIN_USD + 0.0001) * safeRate);
}

export function getProductionLimits(
  env: EnvMap = process.env,
  liveFxRate: number = DEFAULT_FALLBACK_FX_RATE
): ProductionLimits {
  const explicitMin = parseOptionalPositiveNumber(env.PRODUCTION_MIN_THB);
  const minThb = explicitMin ?? computeDynamicMinThb(liveFxRate);
  const maxThb = parseOptionalPositiveNumber(env.PRODUCTION_MAX_THB);
  const dailyUserCapThb = parseOptionalPositiveNumber(env.PRODUCTION_DAILY_USER_CAP_THB);
  const globalCapUsd =
    parseOptionalPositiveNumber(env.TENANT_SHARED_ALLOWANCE_USD) ??
    parseOptionalPositiveNumber(env.PRODUCTION_GLOBAL_CAP_USD) ??
    5000;
  const maxSwapUsdc =
    parseOptionalPositiveNumber(env.PRODUCTION_MAX_SWAP_USDC) ?? 650;

  return {
    minUsd: GAIAN_MIN_USD,
    minThb,
    maxThb,
    dailyUserCapThb,
    globalCapUsd,
    maxSwapUsdc,
  };
}

export function getMaxPilotThb(env: EnvMap = process.env): number | null {
  return getProductionLimits(env).maxThb;
}

export function getProductionReadinessStatus(
  env: EnvMap = process.env,
  liveFxRate: number = DEFAULT_FALLBACK_FX_RATE
): ProductionReadinessStatus {
  const productionEnabled = env.PRODUCTION_PAYMENTS_ENABLED === "true";
  const gaianProdConfigured = Boolean(
    env.GAIAN_PROD_API_KEY?.trim() && env.GAIAN_PROD_API_SECRET?.trim()
  );
  const supabaseReady = isSupabaseConfigured(env);
  const storageBackend: StoreBackend = supabaseReady ? "supabase" : "sqlite";
  const limits = getProductionLimits(env, liveFxRate);
  const allowlistActive = Boolean(env.PRODUCTION_ALLOWLIST_WALLETS?.trim());
  const blockers: string[] = [];

  if (!productionEnabled) {
    blockers.push("PRODUCTION_PAYMENTS_ENABLED is not set to 'true' (kill-switch active).");
  }
  if (!gaianProdConfigured) {
    blockers.push("GAIAN_PROD_API_KEY / GAIAN_PROD_API_SECRET are not configured.");
  }
  if (env.VERCEL === "1" && !supabaseReady) {
    blockers.push(
      "Supabase cloud persistence (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) is required on Vercel."
    );
  }

  return {
    productionEnabled,
    gaianProdConfigured,
    storageBackend,
    minUsd: limits.minUsd,
    minThb: limits.minThb,
    maxThb: limits.maxThb,
    maxPilotThb: limits.maxThb,
    dailyUserCapThb: limits.dailyUserCapThb,
    globalCapUsd: limits.globalCapUsd,
    maxSwapUsdc: limits.maxSwapUsdc,
    allowlistActive,
    blockers,
  };
}

export function assertProductionPaymentAuthorized(
  amountThb: number,
  env: EnvMap = process.env,
  liveFxRate: number = DEFAULT_FALLBACK_FX_RATE
): void {
  const status = getProductionReadinessStatus(env, liveFxRate);
  if (!status.productionEnabled) {
    throw new Error(
      "Production payments are currently paused by emergency kill-switch (PRODUCTION_PAYMENTS_ENABLED != 'true')."
    );
  }
  if (!status.gaianProdConfigured) {
    throw new Error(
      "Gaian production credentials (GAIAN_PROD_API_KEY / GAIAN_PROD_API_SECRET) are missing."
    );
  }
  if (env.VERCEL === "1" && status.storageBackend !== "supabase") {
    throw new Error(
      "Cloud persistence (Supabase) must be configured before accepting production payments on Vercel."
    );
  }
  if (!Number.isFinite(amountThb) || amountThb <= 0) {
    throw new Error("Enter a valid positive THB payment amount.");
  }
  if (status.maxThb !== null && amountThb > status.maxThb) {
    throw new Error(
      `Amount (฿${amountThb.toFixed(2)}) exceeds the configured per-payment limit (฿${status.maxThb.toFixed(2)}).`
    );
  }
}

export interface ProductionUserRecord {
  id: string;
  walletAddress: string | null;
  authProvider: string | null;
  gaianProdUserId: string | null;
}

export function assertPublicProductionAuthorized(params: {
  amountThb: number;
  user: ProductionUserRecord;
  dailySpentThb?: number;
  globalSpentUsd?: number;
  liveFxRate?: number;
  env?: EnvMap;
}): void {
  const env = params.env ?? process.env;
  const fxRate = params.liveFxRate ?? DEFAULT_FALLBACK_FX_RATE;
  assertProductionPaymentAuthorized(params.amountThb, env, fxRate);

  const isVerifiedWallet =
    Boolean(params.user.walletAddress) &&
    (params.user.authProvider === "coinbase-cdp-verified" ||
      params.user.authProvider === "external-ed25519-verified");

  if (!isVerifiedWallet) {
    throw new Error(
      "Production payments require a verified wallet (Coinbase Embedded Wallet or signed external Solana wallet)."
    );
  }

  const allowlistRaw = env.PRODUCTION_ALLOWLIST_WALLETS?.trim();
  if (allowlistRaw) {
    const allowed = new Set(
      allowlistRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
    if (!allowed.has(params.user.walletAddress!)) {
      throw new Error(
        "Your wallet is not on the current beta rollout allowlist."
      );
    }
  }

  if (!params.user.gaianProdUserId) {
    throw new Error(
      "Complete identity verification (KYC) in Wallet before paying on Mainnet."
    );
  }

  const limits = getProductionLimits(env, fxRate);
  if (
    limits.dailyUserCapThb !== null &&
    typeof params.dailySpentThb === "number" &&
    Number.isFinite(params.dailySpentThb)
  ) {
    if (params.dailySpentThb + params.amountThb > limits.dailyUserCapThb) {
      const remaining = Math.max(0, limits.dailyUserCapThb - params.dailySpentThb);
      throw new Error(
        `Daily payment limit reached (฿${limits.dailyUserCapThb.toFixed(0)} / 24h; ฿${remaining.toFixed(2)} remaining).`
      );
    }
  }

  if (typeof params.globalSpentUsd === "number" && Number.isFinite(params.globalSpentUsd)) {
    const estOrderUsd = params.amountThb / fxRate;
    if (params.globalSpentUsd + estOrderUsd > limits.globalCapUsd) {
      throw new Error(
        `Platform shared allowance reached ($${limits.globalCapUsd.toFixed(0)} USD tenant limit including pending payments).`
      );
    }
  }
}

const IN_FLIGHT_ORDER_STATUSES = new Set([
  "AWAITING_SIGNATURE",
  "SUBMITTING",
  "ONCHAIN_CONFIRMED",
  "SETTLING",
  "FAILED_ONCHAIN_REFUND_NEEDED",
]);

export function assertNoConcurrentInFlightOrder(
  existingProductionOrders: Array<{ status: string; orderId?: string; providerOrderId?: string | null }>,
  allowMatchingProviderOrderId?: string | null
): void {
  const active = existingProductionOrders.find((o) => {
    if (!IN_FLIGHT_ORDER_STATUSES.has(o.status)) return false;
    if (
      allowMatchingProviderOrderId &&
      o.status === "SUBMITTING" &&
      o.providerOrderId === allowMatchingProviderOrderId
    ) {
      return false;
    }
    return true;
  });

  if (active) {
    throw new Error(
      `You already have an active payment in progress (${active.orderId ?? "pending"}: ${active.status}). Complete or reconcile it before starting a new payment.`
    );
  }
}

export function createGaianProductionClient(
  env: EnvMap = process.env
): GaianClient {
  assertProductionPaymentAuthorized(getProductionLimits(env).minThb, env);
  return new GaianClient({
    apiKey: env.GAIAN_PROD_API_KEY!.trim(),
    secretKey: env.GAIAN_PROD_API_SECRET!.trim(),
    environment: "production",
  });
}

export function createGaianReadOnlyProductionClient(
  env: EnvMap = process.env
): GaianClient {
  const apiKey = env.GAIAN_PROD_API_KEY?.trim();
  const secretKey = env.GAIAN_PROD_API_SECRET?.trim();
  if (!apiKey || !secretKey) {
    throw new Error("Gaian production API keys are not configured on this server.");
  }
  return new GaianClient({
    apiKey,
    secretKey,
    environment: "production",
  });
}
