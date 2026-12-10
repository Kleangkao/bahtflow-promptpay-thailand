/**
 * Server-only CoinGecko Pro (Analyst) Market Data Service.
 *
 * SECURITY & SEPARATION INVARIANTS:
 * - Reads `COINGECKO_API_KEY` exclusively on the server (`x-cg-pro-api-key` header).
 *   Never exposes the key to browsers, logs, or client bundles.
 * - Strictly separates market valuations from:
 *     1) On-chain balances (authoritative token quantities)
 *     2) Executable DFlow / cross-chain swap quotes
 *     3) Gaian settlement quotes & actual settled costs
 * - Identifies assets by `{ chain, addressOrMint }` — never by ticker symbol alone.
 * - Never silently assigns $0 to unpriced assets (`priceStatus: "unavailable"`).
 * - Never marks an asset spendable solely because CoinGecko prices it.
 */

import { getBahtFlowStore } from "@/lib/db/store";

export type MarketChain = "solana" | "base" | "ethereum" | "bsc" | "arbitrum" | "polygon";

export type AssetTokenStandard = "native" | "spl" | "token-2022" | "erc20";

export type PriceFreshness = "fresh" | "stale" | "unavailable";

export type ChartRange = "24H" | "7D" | "30D" | "1Y";

export interface AssetValuationInput {
  chain: MarketChain;
  /** Canonical mint/contract address, or "native" for SOL / ETH / BNB / POL. */
  addressOrMint: string;
  symbol: string;
  name: string;
  decimals: number;
  balanceUi: number;
  tokenStandard: AssetTokenStandard;
  isNativeStablecoin?: boolean;
  isWrappedOrBridged?: boolean;
  isVerified?: boolean;
  isFrozen?: boolean;
  spendableForPromptPay?: boolean;
  fallbackLogoUrl?: string | null;
}

export interface ValuatedAsset extends AssetValuationInput {
  coingeckoId: string | null;
  logoUrl: string | null;
  usdPrice: number | null;
  thbPrice: number | null;
  usdValue: number | null;
  thbValue: number | null;
  change24hPct: number | null;
  priceStatus: PriceFreshness;
  priceUpdatedAtIso: string | null;
  source: "coingecko-analyst" | "unavailable";
}

export interface PortfolioValuationResponse {
  available: boolean;
  unavailableReason?: string;
  source: "coingecko-analyst" | "unavailable";
  attribution: {
    text: string;
    url: string;
  };
  capturedAtIso: string;
  freshness: PriceFreshness;
  totalPortfolioUsd: number | null;
  totalPortfolioThb: number | null;
  spendableUsd: number;
  hasUnpricedAssets: boolean;
  assets: ValuatedAsset[];
  creditsUsedSession: number;
}

export interface AssetChartPoint {
  timestampMs: number;
  priceUsd: number;
}

export interface AssetChartResponse {
  available: boolean;
  unavailableReason?: string;
  chain: MarketChain;
  addressOrMint: string;
  range: ChartRange;
  points: AssetChartPoint[];
  changePctInRange: number | null;
  minUsd: number | null;
  maxUsd: number | null;
  capturedAtIso: string;
  attribution: {
    text: string;
    url: string;
  };
}

export interface AssetMarketDetailsResponse {
  available: boolean;
  unavailableReason?: string;
  chain: MarketChain;
  addressOrMint: string;
  coingeckoId: string | null;
  marketCapUsd: number | null;
  marketCapRank: number | null;
  volume24hUsd: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  description: string | null;
  capturedAtIso: string;
  attribution: {
    text: string;
    url: string;
  };
}

const COINGECKO_PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const REQUEST_TIMEOUT_MS = 8_000;
const PRICE_CACHE_TTL_MS = 30_000;
const STALE_CACHE_GRACE_MS = 5 * 60_000;
const CHART_CACHE_TTL_MS = 120_000;
const DETAILS_CACHE_TTL_MS = 5 * 60_000;
const META_CACHE_TTL_MS = 60 * 60_000;

export const COINGECKO_ATTRIBUTION = {
  text: "Data provided by CoinGecko",
  url: "https://www.coingecko.com/en/api",
} as const;

const CHAIN_TO_CG_PLATFORM: Record<MarketChain, string> = {
  solana: "solana",
  base: "base",
  ethereum: "ethereum",
  bsc: "binance-smart-chain",
  arbitrum: "arbitrum-one",
  polygon: "polygon-pos",
};

const CHAIN_TO_GECKOTERMINAL_NET: Record<MarketChain, string> = {
  solana: "solana",
  base: "base",
  ethereum: "eth",
  bsc: "bsc",
  arbitrum: "arbitrum",
  polygon: "polygon_pos",
};

const NATIVE_COINGECKO_IDS: Record<
  MarketChain,
  { id: string; logoUrl: string; symbol: string; name: string }
> = {
  solana: {
    id: "solana",
    symbol: "SOL",
    name: "Solana",
    logoUrl: "https://assets.coingecko.com/coins/images/4128/small/solana.png",
  },
  base: {
    id: "ethereum",
    symbol: "ETH",
    name: "Ethereum (Base)",
    logoUrl: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
  },
  ethereum: {
    id: "ethereum",
    symbol: "ETH",
    name: "Ethereum",
    logoUrl: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
  },
  bsc: {
    id: "binancecoin",
    symbol: "BNB",
    name: "BNB",
    logoUrl: "https://assets.coingecko.com/coins/images/825/small/bnb-icon2_2x.png",
  },
  arbitrum: {
    id: "ethereum",
    symbol: "ETH",
    name: "Ethereum (Arbitrum)",
    logoUrl: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
  },
  polygon: {
    id: "matic-network",
    symbol: "POL",
    name: "Polygon",
    logoUrl: "https://assets.coingecko.com/coins/images/4713/small/polygon.png",
  },
};

// Verified canonical mint/contract -> CoinGecko ID & official logo fallback
const KNOWN_TOKEN_META: Record<
  string,
  { coingeckoId: string; logoUrl: string; isNativeStablecoin?: boolean }
> = {
  // Solana native SOL wrapped mint
  So11111111111111111111111111111111111111112: {
    coingeckoId: "solana",
    logoUrl: "https://assets.coingecko.com/coins/images/4128/small/solana.png",
  },
  // Solana USDC
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
    coingeckoId: "usd-coin",
    logoUrl: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
    isNativeStablecoin: true,
  },
  // Solana USDT
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: {
    coingeckoId: "tether",
    logoUrl: "https://assets.coingecko.com/coins/images/325/small/Tether.png",
    isNativeStablecoin: true,
  },
  // Solana JUP
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: {
    coingeckoId: "jupiter-exchange-solana",
    logoUrl: "https://assets.coingecko.com/coins/images/34188/small/jup.png",
  },
  // Solana BONK
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
    coingeckoId: "bonk",
    logoUrl: "https://assets.coingecko.com/coins/images/28600/small/bonk.jpg",
  },
  // Solana PYUSD
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": {
    coingeckoId: "paypal-usd",
    logoUrl: "https://assets.coingecko.com/coins/images/31212/small/PYUSD_Logo_%282%29.png",
    isNativeStablecoin: true,
  },
  // Solana JitoSOL
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: {
    coingeckoId: "jito-staked-sol",
    logoUrl: "https://assets.coingecko.com/coins/images/28046/small/JitoSOL-200.png",
  },
  // Base USDC (lowercase key lookup used for EVM)
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": {
    coingeckoId: "usd-coin",
    logoUrl: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
    isNativeStablecoin: true,
  },
  // BSC USDT
  "0x55d398326f99059ff775485246999027b3197955": {
    coingeckoId: "tether",
    logoUrl: "https://assets.coingecko.com/coins/images/325/small/Tether.png",
    isNativeStablecoin: true,
  },
  // Ethereum USDC
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": {
    coingeckoId: "usd-coin",
    logoUrl: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
    isNativeStablecoin: true,
  },
  // Arbitrum USDC
  "0xaf88d065e77c8cc2239327c5edb3a432268e5831": {
    coingeckoId: "usd-coin",
    logoUrl: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
    isNativeStablecoin: true,
  },
  // Polygon USDC
  "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359": {
    coingeckoId: "usd-coin",
    logoUrl: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
    isNativeStablecoin: true,
  },
};

interface CachedPriceEntry {
  usd: number;
  thb: number | null;
  change24hPct: number | null;
  updatedAtMs: number;
  expiresAtMs: number;
  staleUntilMs: number;
}

interface CachedChartEntry {
  data: AssetChartResponse;
  expiresAtMs: number;
}

interface CachedLogoEntry {
  logoUrl: string | null;
  coingeckoId: string | null;
  expiresAtMs: number;
}

const priceCache = new Map<string, CachedPriceEntry>();
const negativeCache = new Map<string, number>();
const chartCache = new Map<string, CachedChartEntry>();
const detailsCache = new Map<string, { data: AssetMarketDetailsResponse; expiresAtMs: number }>();
const metaCache = new Map<string, CachedLogoEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();
let creditsUsedSession = 0;

export function isCoinGeckoConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.COINGECKO_API_KEY?.trim());
}

export function getCoinGeckoSessionMetrics() {
  return {
    configured: isCoinGeckoConfigured(),
    creditsUsedSession,
    cachedPriceEntries: priceCache.size,
    cachedChartEntries: chartCache.size,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

function normalizeAddressKey(chain: MarketChain, addressOrMint: string): string {
  if (addressOrMint === "native" || addressOrMint === "So11111111111111111111111111111111111111112") {
    return `${chain}:native:${NATIVE_COINGECKO_IDS[chain].id}`;
  }
  const normalizedAddr = chain === "solana" ? addressOrMint.trim() : addressOrMint.trim().toLowerCase();
  return `${chain}:${normalizedAddr}`;
}

function lookupKnownMeta(chain: MarketChain, addressOrMint: string) {
  if (addressOrMint === "native") {
    const n = NATIVE_COINGECKO_IDS[chain];
    return { coingeckoId: n.id, logoUrl: n.logoUrl, isNativeStablecoin: false };
  }
  const key = chain === "solana" ? addressOrMint.trim() : addressOrMint.trim().toLowerCase();
  return KNOWN_TOKEN_META[key] ?? null;
}

const MAX_UPSTREAM_CALLS_PER_MIN = 120;
const MAX_UPSTREAM_CALLS_PER_MONTH = 450_000;

async function checkAndRecordUpstreamBudget(): Promise<void> {
  const now = new Date();
  const minBucket = Math.floor(now.getTime() / 60_000);
  const monthBucket = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const store = getBahtFlowStore();

  const [minRes, monthRes] = await Promise.all([
    store.consumeSharedBudget(`coingecko:min:${minBucket}`, MAX_UPSTREAM_CALLS_PER_MIN, 60_000),
    store.consumeSharedBudget(
      `coingecko:month:${monthBucket}`,
      MAX_UPSTREAM_CALLS_PER_MONTH,
      32 * 86_400_000
    ),
  ]);

  if (!minRes.allowed) {
    throw new Error("CoinGecko shared per-minute budget reached; serving cached/fallback state.");
  }
  if (!monthRes.allowed) {
    throw new Error("CoinGecko shared monthly safety budget reached; serving cached/fallback state.");
  }
}

async function fetchCoinGeckoJson<T>(
  path: string,
  apiKey: string,
  retries = 2
): Promise<T> {
  const dedupeKey = `cg:${path}`;
  const existing = inFlightRequests.get(dedupeKey) as Promise<T> | undefined;
  if (existing) return existing;

  const task = (async () => {
    await checkAndRecordUpstreamBudget();
    let lastErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(`${COINGECKO_PRO_BASE}${path}`, {
          headers: {
            Accept: "application/json",
            "x-cg-pro-api-key": apiKey,
          },
          cache: "no-store",
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (res.status === 200) {
          creditsUsedSession += 1;
          return (await res.json()) as T;
        }
        if ((res.status === 429 || res.status >= 500) && attempt < retries) {
          const waitMs = 350 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        const errBody = await res.text().catch(() => "");
        throw new Error(`CoinGecko API HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ""}`);
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (attempt < retries) {
          const waitMs = 350 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("CoinGecko request failed.");
  })();

  inFlightRequests.set(dedupeKey, task);
  try {
    return await task;
  } finally {
    inFlightRequests.delete(dedupeKey);
  }
}

let cachedKeyUsage: { expiresAtMs: number; data: Awaited<ReturnType<typeof getCoinGeckoKeyUsageUncached>> } | null = null;

async function getCoinGeckoKeyUsageUncached() {
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) {
    return { configured: false, error: "COINGECKO_API_KEY is not configured." };
  }
  try {
    const data = await fetchCoinGeckoJson<{
      plan?: string;
      rate_limit_request_per_minute?: number;
      monthly_call_credit?: number;
      current_remaining_monthly_calls?: number;
    }>("/key", apiKey, 1);
    return {
      configured: true,
      plan: data.plan,
      rateLimitPerMin: data.rate_limit_request_per_minute,
      monthlyCredits: data.monthly_call_credit,
      remainingMonthlyCredits: data.current_remaining_monthly_calls,
    };
  } catch (err) {
    return {
      configured: true,
      error: err instanceof Error ? err.message : "Failed to query CoinGecko /key",
    };
  }
}

export async function getCoinGeckoKeyUsage(): Promise<{
  configured: boolean;
  plan?: string;
  rateLimitPerMin?: number;
  monthlyCredits?: number;
  remainingMonthlyCredits?: number;
  error?: string;
}> {
  const now = Date.now();
  if (cachedKeyUsage && cachedKeyUsage.expiresAtMs > now) {
    return cachedKeyUsage.data;
  }
  const res = await getCoinGeckoKeyUsageUncached();
  if (res.configured && !res.error) {
    cachedKeyUsage = { expiresAtMs: now + 5 * 60_000, data: res };
  }
  return res;
}

export async function valuatePortfolioAssets(
  inputs: AssetValuationInput[]
): Promise<PortfolioValuationResponse> {
  const now = Date.now();
  const capturedAtIso = new Date(now).toISOString();
  const apiKey = process.env.COINGECKO_API_KEY?.trim();

  const spendableUsd = Number(
    inputs
      .filter((a) => a.spendableForPromptPay)
      .reduce((acc, a) => acc + (Number.isFinite(a.balanceUi) ? a.balanceUi : 0), 0)
      .toFixed(2)
  );

  if (!apiKey) {
    return {
      available: false,
      unavailableReason: "COINGECKO_API_KEY not configured on server.",
      source: "unavailable",
      attribution: COINGECKO_ATTRIBUTION,
      capturedAtIso,
      freshness: "unavailable",
      totalPortfolioUsd: null,
      totalPortfolioThb: null,
      spendableUsd,
      hasUnpricedAssets: inputs.length > 0,
      assets: inputs.map((a) => {
        const meta = lookupKnownMeta(a.chain, a.addressOrMint);
        return {
          ...a,
          coingeckoId: meta?.coingeckoId ?? null,
          logoUrl: a.fallbackLogoUrl ?? meta?.logoUrl ?? null,
          usdPrice: null,
          thbPrice: null,
          usdValue: null,
          thbValue: null,
          change24hPct: null,
          priceStatus: "unavailable",
          priceUpdatedAtIso: null,
          source: "unavailable",
        };
      }),
      creditsUsedSession,
    };
  }

  // Group uncached assets into batched CoinGecko calls:
  // 1) Native / known CoinGecko IDs -> GET /simple/price
  // 2) Contract/mint addresses per chain -> GET /simple/token_price/{platform} (up to 100/call)
  const nativeIdsNeeded = new Set<string>();
  const contractsNeededByChain = new Map<MarketChain, Set<string>>();

  for (const item of inputs) {
    const cacheKey = normalizeAddressKey(item.chain, item.addressOrMint);
    const cached = priceCache.get(cacheKey);
    if (cached && cached.expiresAtMs > now) continue;
    const negUntil = negativeCache.get(cacheKey);
    if (negUntil && negUntil > now) continue;

    if (
      item.addressOrMint === "native" ||
      item.addressOrMint === "So11111111111111111111111111111111111111112"
    ) {
      nativeIdsNeeded.add(NATIVE_COINGECKO_IDS[item.chain].id);
    } else {
      const known = lookupKnownMeta(item.chain, item.addressOrMint);
      if (known?.coingeckoId) {
        nativeIdsNeeded.add(known.coingeckoId);
      }
      const set = contractsNeededByChain.get(item.chain) ?? new Set<string>();
      set.add(item.chain === "solana" ? item.addressOrMint.trim() : item.addressOrMint.trim().toLowerCase());
      contractsNeededByChain.set(item.chain, set);
    }
  }

  // Include usd-coin only when uncached assets actually need a USD->THB cross rate
  if (nativeIdsNeeded.size > 0 || contractsNeededByChain.size > 0) {
    nativeIdsNeeded.add("usd-coin");
  }

  type SimplePriceMap = Record<
    string,
    {
      usd?: number;
      thb?: number;
      usd_24h_change?: number;
      last_updated_at?: number;
    }
  >;

  let usdToThbMarketRate: number | null = null;
  let simplePriceData: SimplePriceMap = {};

  if (nativeIdsNeeded.size > 0) {
    try {
      const ids = Array.from(nativeIdsNeeded).join(",");
      simplePriceData = await fetchCoinGeckoJson<SimplePriceMap>(
        `/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd,thb&include_24hr_change=true&include_last_updated_at=true`,
        apiKey
      );
      if (typeof simplePriceData["usd-coin"]?.thb === "number" && simplePriceData["usd-coin"].thb > 0) {
        usdToThbMarketRate = simplePriceData["usd-coin"].thb;
      }
    } catch {
      // Fall back gracefully to stale cache or unavailable
    }
  }

  // Batch token_price/{platform} queries (up to 100 contracts per request)
  const tokenPriceByChain = new Map<MarketChain, SimplePriceMap>();
  await Promise.all(
    Array.from(contractsNeededByChain.entries()).map(async ([chain, addrs]) => {
      const platform = CHAIN_TO_CG_PLATFORM[chain];
      const list = Array.from(addrs).slice(0, 100);
      if (list.length === 0) return;
      try {
        const res = await fetchCoinGeckoJson<SimplePriceMap>(
          `/simple/token_price/${platform}?contract_addresses=${encodeURIComponent(
            list.join(",")
          )}&vs_currencies=usd,thb&include_24hr_change=true&include_last_updated_at=true`,
          apiKey
        );
        tokenPriceByChain.set(chain, res);
      } catch {
        // Non-fatal: fallback to GeckoTerminal or stale cache
      }
    })
  );

  // Fallback to Analyst-tier GeckoTerminal batch endpoint for any contract still unpriced
  for (const [chain, addrs] of contractsNeededByChain.entries()) {
    const cgTokenRes = tokenPriceByChain.get(chain) ?? {};
    const missing = Array.from(addrs).filter((addr) => {
      const hit = cgTokenRes[addr] ?? cgTokenRes[addr.toLowerCase()];
      return !hit || typeof hit.usd !== "number";
    });
    if (missing.length === 0) continue;
    try {
      const net = CHAIN_TO_GECKOTERMINAL_NET[chain];
      const gtRes = await fetchCoinGeckoJson<{
        data?: { attributes?: { token_prices?: Record<string, string> } };
      }>(`/onchain/simple/networks/${net}/token_price/${encodeURIComponent(missing.join(","))}`, apiKey);
      const prices = gtRes.data?.attributes?.token_prices ?? {};
      for (const addr of missing) {
        const rawUsd = prices[addr] ?? prices[addr.toLowerCase()];
        const parsedUsd = rawUsd ? Number.parseFloat(rawUsd) : NaN;
        if (Number.isFinite(parsedUsd) && parsedUsd > 0) {
          cgTokenRes[addr] = {
            usd: parsedUsd,
            thb: usdToThbMarketRate ? parsedUsd * usdToThbMarketRate : undefined,
          };
        }
      }
      tokenPriceByChain.set(chain, cgTokenRes);
    } catch {
      // Leave unpriced cleanly
    }
  }

  let anyFresh = false;
  let anyStale = false;
  let hasUnpricedAssets = false;
  let totalPortfolioUsdSum = 0;
  let totalPortfolioThbSum = 0;
  let pricedCount = 0;

  const assets: ValuatedAsset[] = inputs.map((item) => {
    const cacheKey = normalizeAddressKey(item.chain, item.addressOrMint);
    const knownMeta = lookupKnownMeta(item.chain, item.addressOrMint);
    const metaHit = metaCache.get(cacheKey);
    const resolvedLogo =
      item.fallbackLogoUrl ??
      (metaHit && metaHit.expiresAtMs > now ? metaHit.logoUrl : null) ??
      knownMeta?.logoUrl ??
      null;

    // Check fresh cache first
    const existingCache = priceCache.get(cacheKey);
    let priceEntry: CachedPriceEntry | null = null;
    let status: PriceFreshness = "unavailable";

    if (existingCache && existingCache.expiresAtMs > now) {
      priceEntry = existingCache;
      status = "fresh";
    } else {
      let rawHit:
        | { usd?: number; thb?: number; usd_24h_change?: number; last_updated_at?: number }
        | undefined;

      if (
        item.addressOrMint === "native" ||
        item.addressOrMint === "So11111111111111111111111111111111111111112"
      ) {
        rawHit = simplePriceData[NATIVE_COINGECKO_IDS[item.chain].id];
      } else {
        const chainMap = tokenPriceByChain.get(item.chain) ?? {};
        const addrKey =
          item.chain === "solana" ? item.addressOrMint.trim() : item.addressOrMint.trim().toLowerCase();
        rawHit = chainMap[addrKey] ?? chainMap[addrKey.toLowerCase()];
        if ((!rawHit || typeof rawHit.usd !== "number") && knownMeta?.coingeckoId) {
          rawHit = simplePriceData[knownMeta.coingeckoId];
        }
      }

      if (rawHit && typeof rawHit.usd === "number" && Number.isFinite(rawHit.usd)) {
        const thb =
          typeof rawHit.thb === "number" && Number.isFinite(rawHit.thb)
            ? rawHit.thb
            : usdToThbMarketRate
              ? rawHit.usd * usdToThbMarketRate
              : null;
        priceEntry = {
          usd: rawHit.usd,
          thb,
          change24hPct:
            typeof rawHit.usd_24h_change === "number" && Number.isFinite(rawHit.usd_24h_change)
              ? rawHit.usd_24h_change
              : null,
          updatedAtMs: rawHit.last_updated_at ? rawHit.last_updated_at * 1000 : now,
          expiresAtMs: now + PRICE_CACHE_TTL_MS,
          staleUntilMs: now + STALE_CACHE_GRACE_MS,
        };
        priceCache.set(cacheKey, priceEntry);
        negativeCache.delete(cacheKey);
        status = "fresh";
      } else if (existingCache && existingCache.staleUntilMs > now) {
        priceEntry = existingCache;
        status = "stale";
      } else {
        negativeCache.set(cacheKey, now + 60_000);
      }
    }

    if (status === "fresh") anyFresh = true;
    else if (status === "stale") anyStale = true;
    else hasUnpricedAssets = true;

    const usdPrice = priceEntry ? priceEntry.usd : null;
    const thbPrice = priceEntry ? priceEntry.thb : null;
    const usdValue = usdPrice !== null ? Number((item.balanceUi * usdPrice).toFixed(4)) : null;
    const thbValue = thbPrice !== null ? Number((item.balanceUi * thbPrice).toFixed(2)) : null;

    if (usdValue !== null) {
      totalPortfolioUsdSum += usdValue;
      pricedCount += 1;
    }
    if (thbValue !== null) {
      totalPortfolioThbSum += thbValue;
    }

    return {
      ...item,
      coingeckoId: knownMeta?.coingeckoId ?? metaHit?.coingeckoId ?? null,
      logoUrl: resolvedLogo,
      usdPrice,
      thbPrice,
      usdValue,
      thbValue,
      change24hPct: priceEntry?.change24hPct ?? null,
      priceStatus: status,
      priceUpdatedAtIso: priceEntry ? new Date(priceEntry.updatedAtMs).toISOString() : null,
      source: status === "unavailable" ? "unavailable" : "coingecko-analyst",
    };
  });

  const overallFreshness: PriceFreshness = anyFresh
    ? "fresh"
    : anyStale
      ? "stale"
      : "unavailable";

  return {
    available: pricedCount > 0,
    source: pricedCount > 0 ? "coingecko-analyst" : "unavailable",
    attribution: COINGECKO_ATTRIBUTION,
    capturedAtIso,
    freshness: overallFreshness,
    totalPortfolioUsd: pricedCount > 0 ? Number(totalPortfolioUsdSum.toFixed(2)) : null,
    totalPortfolioThb:
      pricedCount > 0 && totalPortfolioThbSum > 0 ? Number(totalPortfolioThbSum.toFixed(2)) : null,
    spendableUsd,
    hasUnpricedAssets,
    assets,
    creditsUsedSession,
  };
}

export async function getAssetHistoricalChart(params: {
  chain: MarketChain;
  addressOrMint: string;
  range: ChartRange;
}): Promise<AssetChartResponse> {
  const { chain, addressOrMint, range } = params;
  const now = Date.now();
  const capturedAtIso = new Date(now).toISOString();
  const apiKey = process.env.COINGECKO_API_KEY?.trim();

  const cacheKey = `${normalizeAddressKey(chain, addressOrMint)}:${range}`;
  const cached = chartCache.get(cacheKey);
  if (cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  if (!apiKey) {
    return {
      available: false,
      unavailableReason: "COINGECKO_API_KEY not configured on server.",
      chain,
      addressOrMint,
      range,
      points: [],
      changePctInRange: null,
      minUsd: null,
      maxUsd: null,
      capturedAtIso,
      attribution: COINGECKO_ATTRIBUTION,
    };
  }

  const daysMap: Record<ChartRange, string> = {
    "24H": "1",
    "7D": "7",
    "30D": "30",
    "1Y": "365",
  };
  const days = daysMap[range];
  const known = lookupKnownMeta(chain, addressOrMint);

  try {
    let rawChart: { prices?: Array<[number, number]> };
    if (
      addressOrMint === "native" ||
      addressOrMint === "So11111111111111111111111111111111111111112"
    ) {
      const id = NATIVE_COINGECKO_IDS[chain].id;
      rawChart = await fetchCoinGeckoJson<{ prices?: Array<[number, number]> }>(
        `/coins/${id}/market_chart?vs_currency=usd&days=${days}`,
        apiKey
      );
    } else if (known?.coingeckoId) {
      rawChart = await fetchCoinGeckoJson<{ prices?: Array<[number, number]> }>(
        `/coins/${known.coingeckoId}/market_chart?vs_currency=usd&days=${days}`,
        apiKey
      );
    } else {
      const platform = CHAIN_TO_CG_PLATFORM[chain];
      const addr = chain === "solana" ? addressOrMint.trim() : addressOrMint.trim().toLowerCase();
      rawChart = await fetchCoinGeckoJson<{ prices?: Array<[number, number]> }>(
        `/coins/${platform}/contract/${encodeURIComponent(addr)}/market_chart?vs_currency=usd&days=${days}`,
        apiKey
      );
    }

    const rawPoints = (rawChart.prices ?? [])
      .filter((pair) => Array.isArray(pair) && Number.isFinite(pair[0]) && Number.isFinite(pair[1]))
      .map(([timestampMs, priceUsd]) => ({ timestampMs, priceUsd }));

    // Downsample smoothly to <= 64 points for crisp mobile SVG rendering
    const step = Math.max(1, Math.floor(rawPoints.length / 64));
    const points = rawPoints.filter((_, idx) => idx % step === 0 || idx === rawPoints.length - 1);

    const first = points[0]?.priceUsd ?? null;
    const last = points[points.length - 1]?.priceUsd ?? null;
    const changePctInRange =
      first && last && first > 0 ? Number((((last - first) / first) * 100).toFixed(2)) : null;
    const minUsd = points.length > 0 ? Math.min(...points.map((p) => p.priceUsd)) : null;
    const maxUsd = points.length > 0 ? Math.max(...points.map((p) => p.priceUsd)) : null;

    const result: AssetChartResponse = {
      available: points.length > 1,
      unavailableReason: points.length > 1 ? undefined : "Insufficient historical price data.",
      chain,
      addressOrMint,
      range,
      points,
      changePctInRange,
      minUsd,
      maxUsd,
      capturedAtIso,
      attribution: COINGECKO_ATTRIBUTION,
    };
    chartCache.set(cacheKey, { data: result, expiresAtMs: now + CHART_CACHE_TTL_MS });
    return result;
  } catch (err) {
    return {
      available: false,
      unavailableReason: err instanceof Error ? err.message : "Historical chart unavailable.",
      chain,
      addressOrMint,
      range,
      points: [],
      changePctInRange: null,
      minUsd: null,
      maxUsd: null,
      capturedAtIso,
      attribution: COINGECKO_ATTRIBUTION,
    };
  }
}

function summarizeCoinDescription(rawHtml: string | undefined): string | null {
  if (!rawHtml) return null;
  const plain = rawHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return null;
  const sentences = plain.match(/[^.!?]+[.!?]+/g);
  if (sentences && sentences.length > 0) {
    return sentences.slice(0, 2).join(" ").trim();
  }
  return plain.length > 220 ? `${plain.slice(0, 217)}…` : plain;
}

export async function getAssetMarketDetails(params: {
  chain: MarketChain;
  addressOrMint: string;
}): Promise<AssetMarketDetailsResponse> {
  const { chain, addressOrMint } = params;
  const now = Date.now();
  const capturedAtIso = new Date(now).toISOString();
  const cacheKey = normalizeAddressKey(chain, addressOrMint);
  const hit = detailsCache.get(cacheKey);
  if (hit && hit.expiresAtMs > now) {
    return hit.data;
  }

  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) {
    return {
      available: false,
      unavailableReason: "COINGECKO_API_KEY not configured on server.",
      chain,
      addressOrMint,
      coingeckoId: null,
      marketCapUsd: null,
      marketCapRank: null,
      volume24hUsd: null,
      high24hUsd: null,
      low24hUsd: null,
      description: null,
      capturedAtIso,
      attribution: COINGECKO_ATTRIBUTION,
    };
  }

  const known = lookupKnownMeta(chain, addressOrMint);
  try {
    let raw: {
      id?: string;
      market_cap_rank?: number | null;
      description?: { en?: string };
      market_data?: {
        market_cap?: { usd?: number };
        total_volume?: { usd?: number };
        high_24h?: { usd?: number };
        low_24h?: { usd?: number };
      };
    };

    const query =
      "localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false";

    if (
      addressOrMint === "native" ||
      addressOrMint === "So11111111111111111111111111111111111111112"
    ) {
      raw = await fetchCoinGeckoJson(
        `/coins/${NATIVE_COINGECKO_IDS[chain].id}?${query}`,
        apiKey
      );
    } else if (known?.coingeckoId) {
      raw = await fetchCoinGeckoJson(`/coins/${known.coingeckoId}?${query}`, apiKey);
    } else {
      const platform = CHAIN_TO_CG_PLATFORM[chain];
      const addr = chain === "solana" ? addressOrMint.trim() : addressOrMint.trim().toLowerCase();
      raw = await fetchCoinGeckoJson(
        `/coins/${platform}/contract/${encodeURIComponent(addr)}?${query}`,
        apiKey
      );
    }

    const result: AssetMarketDetailsResponse = {
      available: true,
      chain,
      addressOrMint,
      coingeckoId: raw.id ?? known?.coingeckoId ?? null,
      marketCapUsd: raw.market_data?.market_cap?.usd ?? null,
      marketCapRank: raw.market_cap_rank ?? null,
      volume24hUsd: raw.market_data?.total_volume?.usd ?? null,
      high24hUsd: raw.market_data?.high_24h?.usd ?? null,
      low24hUsd: raw.market_data?.low_24h?.usd ?? null,
      description: summarizeCoinDescription(raw.description?.en),
      capturedAtIso,
      attribution: COINGECKO_ATTRIBUTION,
    };
    detailsCache.set(cacheKey, { data: result, expiresAtMs: now + DETAILS_CACHE_TTL_MS });
    return result;
  } catch (err) {
    return {
      available: false,
      unavailableReason: err instanceof Error ? err.message : "Asset market details unavailable.",
      chain,
      addressOrMint,
      coingeckoId: known?.coingeckoId ?? null,
      marketCapUsd: null,
      marketCapRank: null,
      volume24hUsd: null,
      high24hUsd: null,
      low24hUsd: null,
      description: null,
      capturedAtIso,
      attribution: COINGECKO_ATTRIBUTION,
    };
  }
}
