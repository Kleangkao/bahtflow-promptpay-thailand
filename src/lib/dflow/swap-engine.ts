/**
 * Shared DFlow Swap Engine for BahtFlow.
 *
 * Used by BOTH Manual Convert (Manage Funds) and Auto Convert (Review & Confirm)
 * so quote handling, token mints, shortfall sizing, transaction validation,
 * and Activity reconciliation live in a single place.
 *
 * Mainnet-only liquidity: all quotes/simulations are strictly separated from
 * Solana Devnet balances, and real mainnet broadcasts remain disabled.
 */

import type { WalletAdapter } from "@/lib/wallet/types";

export type DFlowConvertibleSymbol = string;

export interface DFlowTokenInfo {
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
  /** Minimum UI amount allowed for conversion to avoid route_not_found dust. */
  minConvertUi: number;
}

export const DFLOW_TOKENS: Record<"SOL" | "USDC" | "USDT" | "JUP", DFlowTokenInfo> = {
  SOL: {
    symbol: "SOL",
    name: "Solana",
    mint: "So11111111111111111111111111111111111111112",
    decimals: 9,
    minConvertUi: 0.005,
  },
  USDC: {
    symbol: "USDC",
    name: "USD Coin",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    decimals: 6,
    minConvertUi: 1,
  },
  USDT: {
    symbol: "USDT",
    name: "Tether USD",
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    decimals: 6,
    minConvertUi: 1,
  },
  JUP: {
    symbol: "JUP",
    name: "Jupiter",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    decimals: 6,
    minConvertUi: 1,
  },
};

export const DFLOW_CONVERTIBLE_ASSETS: string[] = ["SOL", "USDT", "JUP"];

export interface DiscoveredSolanaAsset {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  balanceUi: number;
  isNativeSol: boolean;
  tokenStandard?: "native" | "spl" | "token-2022";
  isFrozen: boolean;
  eligible: boolean;
  ineligibleReason?: string;
  estimatedUsdcValue?: number;
  priceImpactPct?: number;
  routeSummary?: string;
}

export interface AutoConvertConfig {
  enabled: boolean;
  /** Primary asset symbol or mint selected for shortfall conversion. */
  asset: string;
  /** Mint address for the primary asset (preferred over symbol). */
  assetMint?: string;
  /** Explicit list of mints the user authorized for Auto Convert. */
  allowedMints?: string[];
  maxPerPaymentUsd: number;
}

export const DEFAULT_AUTO_CONVERT_CONFIG: AutoConvertConfig = {
  enabled: false,
  asset: "SOL",
  assetMint: DFLOW_TOKENS.SOL.mint,
  allowedMints: [],
  maxPerPaymentUsd: 25,
};

export interface DFlowQuote {
  inputSymbol: string;
  inputMint: string;
  inputAmountAtomic: string;
  inputAmountUi: number;
  outputSymbol: "USDC";
  outputMint: string;
  outAmountAtomic: string;
  estimatedUsdc: number;
  minOutAmountAtomic: string;
  minExpectedUsdc: number;
  slippageBps: number;
  priceImpactPct: number;
  estimatedNetworkFeeSol: number;
  routeSummary: string;
  transactionVersion: string;
  lastValidBlockHeight: number | null;
  unsignedTransactionBase64: string | null;
  swapToken?: string;
  swapTokenExpiresAtMs?: number;
  apiTier: "production-key" | "dev-public";
  environment: "mainnet-readonly";
  quotedAtMs: number;
}

export interface MainnetWalletBalances {
  walletAddress: string;
  sol: number;
  usdc: number;
  usdt: number;
  jup: number;
  /** All discovered non-zero wallet assets (plus SOL) with DFlow route eligibility. */
  assets: DiscoveredSolanaAsset[];
}

export function uiToAtomic(amountUi: number, decimals: number): string {
  const factor = Math.pow(10, decimals);
  return Math.max(1, Math.round(amountUi * factor)).toString();
}

export function atomicToUi(amountAtomic: string | number, decimals: number): number {
  const n = typeof amountAtomic === "string" ? Number(amountAtomic) : amountAtomic;
  if (!Number.isFinite(n)) return 0;
  return n / Math.pow(10, decimals);
}

export const DEFAULT_QUOTE_TTL_MS = 45_000;
export const MAX_ALLOWED_SLIPPAGE_BPS = 200;
export const MAX_ALLOWED_PRICE_IMPACT_PCT = 5;

export function assertValidConvertibleMint(inputMint: string): void {
  if (!inputMint || typeof inputMint !== "string" || inputMint.length < 32) {
    throw new Error("Invalid Solana token mint address.");
  }
  if (inputMint === DFLOW_TOKENS.USDC.mint) {
    throw new Error("USDC is already spendable and does not need conversion.");
  }
}

export function isAssetEligibleForAutoConvert(asset: DiscoveredSolanaAsset): boolean {
  if (asset.mint === DFLOW_TOKENS.USDC.mint) return false;
  if (asset.isFrozen) return false;
  if (!Number.isFinite(asset.balanceUi) || asset.balanceUi <= 0) return false;
  if (!asset.eligible) return false;
  if (typeof asset.priceImpactPct === "number" && asset.priceImpactPct > MAX_ALLOWED_PRICE_IMPACT_PCT) {
    return false;
  }
  return true;
}

export function isDFlowQuoteExpired(
  quote: Pick<DFlowQuote, "quotedAtMs">,
  nowMs = Date.now(),
  ttlMs = DEFAULT_QUOTE_TTL_MS
): boolean {
  return nowMs - quote.quotedAtMs > ttlMs;
}

export interface ValidateConversionInput {
  quote: DFlowQuote;
  availableSourceUi: number;
  nowMs?: number;
  maxSlippageBps?: number;
  maxPriceImpactPct?: number;
  maxPerPaymentUsd?: number;
  requiredShortfallUsdc?: number;
  isFrozen?: boolean;
}

export function validateDFlowConversion(input: ValidateConversionInput): void {
  const {
    quote,
    availableSourceUi,
    nowMs = Date.now(),
    maxSlippageBps = MAX_ALLOWED_SLIPPAGE_BPS,
    maxPriceImpactPct = MAX_ALLOWED_PRICE_IMPACT_PCT,
    maxPerPaymentUsd,
    requiredShortfallUsdc,
    isFrozen = false,
  } = input;

  assertValidConvertibleMint(quote.inputMint);

  if (isFrozen) {
    throw new Error(`Token ${quote.inputSymbol} is frozen and cannot be converted.`);
  }

  if (isDFlowQuoteExpired(quote, nowMs)) {
    throw new Error("DFlow quote expired. Request a fresh quote before continuing.");
  }

  if (!Number.isFinite(availableSourceUi) || availableSourceUi < quote.inputAmountUi) {
    throw new Error(
      `Insufficient ${quote.inputSymbol} balance (${availableSourceUi.toFixed(4)} available, ${quote.inputAmountUi.toFixed(4)} needed).`
    );
  }

  if (quote.slippageBps > maxSlippageBps) {
    throw new Error(
      `Slippage (${(quote.slippageBps / 100).toFixed(2)}%) exceeds safety limit (${(maxSlippageBps / 100).toFixed(2)}%).`
    );
  }

  if (quote.priceImpactPct > maxPriceImpactPct) {
    throw new Error(
      `Price impact (${quote.priceImpactPct.toFixed(2)}%) is too high — asset is too illiquid to auto-convert safely.`
    );
  }

  if (typeof maxPerPaymentUsd === "number" && quote.minExpectedUsdc > maxPerPaymentUsd) {
    throw new Error(
      `Conversion output (${quote.minExpectedUsdc.toFixed(2)} USDC) exceeds your per-payment cap ($${maxPerPaymentUsd.toFixed(2)}).`
    );
  }

  if (
    typeof requiredShortfallUsdc === "number" &&
    quote.minExpectedUsdc < requiredShortfallUsdc
  ) {
    throw new Error(
      `Minimum swap output (${quote.minExpectedUsdc.toFixed(2)} USDC) does not cover shortfall (${requiredShortfallUsdc.toFixed(2)} USDC).`
    );
  }
}

const inFlightConversionKeys = new Set<string>();

export function acquireConversionLock(idempotencyKey: string): void {
  if (inFlightConversionKeys.has(idempotencyKey)) {
    throw new Error("A conversion with this idempotency key is already in progress.");
  }
  inFlightConversionKeys.add(idempotencyKey);
}

export function releaseConversionLock(idempotencyKey: string): void {
  inFlightConversionKeys.delete(idempotencyKey);
}

export function resetConversionLocksForTest(): void {
  inFlightConversionKeys.clear();
}

export interface PendingConversionState {
  idempotencyKey: string;
  inputSymbol: DFlowConvertibleSymbol;
  inputAmountUi: number;
  expectedUsdc: number;
  status: "in_progress" | "uncertain" | "completed";
  createdAtMs: number;
}

export const PENDING_CONVERSION_STORAGE_KEY = "bahtflow_pending_dflow_conversion_v1";

export function savePendingConversion(
  storage: Pick<Storage, "setItem"> | null | undefined,
  pending: PendingConversionState
): void {
  if (!storage) return;
  storage.setItem(PENDING_CONVERSION_STORAGE_KEY, JSON.stringify(pending));
}

export function loadPendingConversion(
  storage: Pick<Storage, "getItem"> | null | undefined
): PendingConversionState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_CONVERSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingConversionState;
    return parsed && parsed.idempotencyKey ? parsed : null;
  } catch {
    return null;
  }
}

export function clearPendingConversion(
  storage: Pick<Storage, "removeItem"> | null | undefined
): void {
  if (!storage) return;
  storage.removeItem(PENDING_CONVERSION_STORAGE_KEY);
}

export async function fetchMainnetBalances(walletAddress: string): Promise<MainnetWalletBalances> {
  const res = await fetch("/api/dflow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "balances", walletAddress }),
  });
  const data = (await res.json()) as { balances?: MainnetWalletBalances; error?: string };
  if (!res.ok || !data.balances) {
    throw new Error(data.error || "Failed to fetch Solana Mainnet balances.");
  }
  return data.balances;
}

export async function requestDFlowQuote(params: {
  inputSymbol: string;
  inputMint?: string;
  decimals?: number;
  inputAmountUi: number;
  userPublicKey?: string | null;
  slippageBps?: number;
}): Promise<DFlowQuote> {
  const res = await fetch("/api/dflow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "quote",
      inputSymbol: params.inputSymbol,
      inputMint: params.inputMint,
      decimals: params.decimals,
      inputAmountUi: params.inputAmountUi,
      userPublicKey: params.userPublicKey || undefined,
      slippageBps: params.slippageBps ?? 50,
    }),
  });
  const data = (await res.json()) as { quote?: DFlowQuote; error?: string };
  if (!res.ok || !data.quote) {
    throw new Error(data.error || "Failed to fetch DFlow quote.");
  }
  return data.quote;
}

/**
 * Requests a DFlow ExactIn quote sized so `minExpectedUsdc >= shortfallUsdc`,
 * accounting for slippage and a small buffer.
 */
export async function requestShortfallDFlowQuote(params: {
  inputSymbol: string;
  inputMint?: string;
  decimals?: number;
  shortfallUsdc: number;
  userPublicKey?: string | null;
  slippageBps?: number;
}): Promise<DFlowQuote> {
  const res = await fetch("/api/dflow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "shortfallQuote",
      inputSymbol: params.inputSymbol,
      inputMint: params.inputMint,
      decimals: params.decimals,
      shortfallUsdc: params.shortfallUsdc,
      userPublicKey: params.userPublicKey || undefined,
      slippageBps: params.slippageBps ?? 50,
    }),
  });
  const data = (await res.json()) as { quote?: DFlowQuote; error?: string };
  if (!res.ok || !data.quote) {
    throw new Error(data.error || "Could not size DFlow quote for shortfall.");
  }
  return data.quote;
}

export interface SafeConversionResult {
  status: "simulated";
  simulatedUsdcReceived: number;
  inputSymbol: DFlowConvertibleSymbol;
  inputAmountUi: number;
  routeSummary: string;
  txInspection: {
    hasUnsignedTx: boolean;
    validDeserializedTx?: boolean;
    transactionVersion: string;
    byteLength: number;
    lastValidBlockHeight: number | null;
  };
}

/**
 * Shared safe conversion executor:
 * Validates wallet adapter compatibility, inspects the unsigned DFlow transaction,
 * verifies simulation/dry-run on the backend (NO mainnet broadcast), and reconciles
 * into Activity conversion history.
 */
export async function executeSafeDFlowConversion(params: {
  adapter: WalletAdapter | null;
  quote: DFlowQuote;
  idempotencyKey?: string;
  availableSourceUi?: number;
  maxPerPaymentUsd?: number;
  requiredShortfallUsdc?: number;
}): Promise<SafeConversionResult> {
  const { adapter, quote } = params;
  if (!adapter || !adapter.getAddress()) {
    throw new Error("Connect a wallet before converting.");
  }

  if (isDFlowQuoteExpired(quote)) {
    throw new Error("DFlow quote expired. Request a fresh quote before continuing.");
  }

  if (typeof params.availableSourceUi === "number") {
    validateDFlowConversion({
      quote,
      availableSourceUi: params.availableSourceUi,
      maxPerPaymentUsd: params.maxPerPaymentUsd,
      requiredShortfallUsdc: params.requiredShortfallUsdc,
    });
  }

  const lockKey =
    params.idempotencyKey ?? `${quote.inputSymbol}:${quote.inputAmountAtomic}:${quote.quotedAtMs}`;
  acquireConversionLock(lockKey);

  try {
    const res = await fetch("/api/dflow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "simulate",
        quote,
        walletAddress: adapter.getAddress(),
      }),
    });
    const data = (await res.json()) as {
      result?: SafeConversionResult;
      error?: string;
    };
    if (!res.ok || !data.result) {
      throw new Error(data.error || "DFlow safe simulation failed.");
    }
    return data.result;
  } finally {
    releaseConversionLock(lockKey);
  }
}
