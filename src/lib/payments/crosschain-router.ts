/**
 * Cross-Chain Routing & Multi-Chain Balance Discovery (Workstream 05).
 *
 * Compares:
 *   1. Direct Gaian Production multi-chain settlement (Base USDC `8453`, BSC USDT `56`)
 *      — ZERO bridge required! Verified live on Gaian Production (`routeId: 5`).
 *   2. Cross-chain bridge -> Solana USDC for chains Gaian Production does not
 *      directly support (`Ethereum`, `Arbitrum`, `Polygon`):
 *      - Mayan Swift (no-key public API, ~2s, exact-out Mode 3)
 *      - Circle CCTP v2 Iris Fee API (permissionless burn-and-mint)
 */

import { EVM_CHAINS, type SupportedEvmChainKey } from "@/lib/wallet/evm-adapters";

export interface EvmChainBalanceSnapshot {
  chain: SupportedEvmChainKey;
  chainId: number;
  chainName: string;
  nativeSymbol: string;
  nativeBalanceUi: number;
  settlementTokenSymbol: "USDC" | "USDT";
  settlementTokenAddress: string;
  settlementTokenBalanceUi: number;
  gaianDirectSupported: boolean;
}

export interface CrossChainRouteQuote {
  provider: "gaian-direct" | "mayan-swift" | "circle-cctp-v2";
  sourceChain: SupportedEvmChainKey;
  sourceChainId: number;
  sourceTokenSymbol: "USDC" | "USDT";
  sourceAmountUi: number;
  destinationChain: "solana" | "base" | "bsc";
  destinationAsset: "USDC" | "USDT";
  expectedOutputUi: number;
  minOutputUi: number;
  bridgeFeeUsd: number;
  estimatedSeconds: number;
  directSettlement: boolean;
  requiresSecondSettlementStep: boolean;
  summary: string;
}

function encodeBalanceOfCall(address: string): string {
  const clean = address.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  return `0x70a08231${clean}`;
}

async function evmRpcCall(rpcUrl: string, method: string, params: unknown[]): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
      signal: controller.signal,
    });
    const json = (await res.json()) as { result?: string };
    return typeof json.result === "string" ? json.result : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchEvmMultiChainBalances(
  evmAddress: string
): Promise<EvmChainBalanceSnapshot[]> {
  if (!/^0x[a-fA-F0-9]{40}$/.test(evmAddress)) {
    throw new Error("Invalid EVM wallet address.");
  }

  const callData = encodeBalanceOfCall(evmAddress);
  const chainKeys: SupportedEvmChainKey[] = ["base", "bsc", "ethereum", "arbitrum", "polygon"];

  const snapshots = await Promise.all(
    chainKeys.map(async (key): Promise<EvmChainBalanceSnapshot> => {
      const cfg = EVM_CHAINS[key];
      const tokenAddr = "usdcAddress" in cfg ? cfg.usdcAddress : cfg.usdtAddress;
      const tokenDecimals = "usdcDecimals" in cfg ? cfg.usdcDecimals : cfg.usdtDecimals;
      const tokenSymbol = "usdcAddress" in cfg ? "USDC" : "USDT";

      const [nativeHex, tokenHex] = await Promise.all([
        evmRpcCall(cfg.rpcUrl, "eth_getBalance", [evmAddress, "latest"]),
        evmRpcCall(cfg.rpcUrl, "eth_call", [{ to: tokenAddr, data: callData }, "latest"]),
      ]);

      const nativeWei = nativeHex ? BigInt(nativeHex) : 0n;
      const tokenRaw = tokenHex && tokenHex !== "0x" ? BigInt(tokenHex) : 0n;

      return {
        chain: key,
        chainId: cfg.chainId,
        chainName: cfg.name,
        nativeSymbol: cfg.nativeSymbol,
        nativeBalanceUi: Number(nativeWei) / 1e18,
        settlementTokenSymbol: tokenSymbol,
        settlementTokenAddress: tokenAddr,
        settlementTokenBalanceUi: Number(tokenRaw) / Math.pow(10, tokenDecimals),
        gaianDirectSupported: cfg.gaianDirectSupported,
      };
    })
  );

  return snapshots;
}

const MAYAN_CHAIN_SLUGS: Record<SupportedEvmChainKey, string> = {
  base: "base",
  bsc: "bsc",
  ethereum: "ethereum",
  arbitrum: "arbitrum",
  polygon: "polygon",
};

const CCTP_DOMAIN_IDS: Partial<Record<SupportedEvmChainKey, number>> = {
  ethereum: 0,
  arbitrum: 3,
  base: 6,
  polygon: 7,
};

export async function quoteCrossChainToSolanaUsdc(params: {
  sourceChain: SupportedEvmChainKey;
  amountUsd: number;
}): Promise<CrossChainRouteQuote[]> {
  const { sourceChain, amountUsd } = params;
  const cfg = EVM_CHAINS[sourceChain];
  const quotes: CrossChainRouteQuote[] = [];

  // 1. If Gaian supports this chain directly (Base USDC / BSC USDT), include direct route first
  if (cfg.gaianDirectSupported) {
    quotes.push({
      provider: "gaian-direct",
      sourceChain,
      sourceChainId: cfg.chainId,
      sourceTokenSymbol: cfg.gaianSettlementCurrency!,
      sourceAmountUi: amountUsd,
      destinationChain: sourceChain as "base" | "bsc",
      destinationAsset: cfg.gaianSettlementCurrency!,
      expectedOutputUi: amountUsd,
      minOutputUi: amountUsd,
      bridgeFeeUsd: 0,
      estimatedSeconds: 12,
      directSettlement: true,
      requiresSecondSettlementStep: false,
      summary: `Direct ${cfg.name} ${cfg.gaianSettlementCurrency} settlement via Gaian (no bridge)`,
    });
  }

  // 2. Non-settling Mayan Swift quote (EVM -> Solana native USDC)
  try {
    const tokenAddr = "usdcAddress" in cfg ? cfg.usdcAddress : cfg.usdtAddress;
    const tokenSymbol = "usdcAddress" in cfg ? "USDC" : "USDT";
    const qs = new URLSearchParams({
      amountIn: amountUsd.toFixed(4),
      fromToken: tokenAddr,
      fromChain: MAYAN_CHAIN_SLUGS[sourceChain],
      toToken: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      toChain: "solana",
      slippageBps: "50",
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const res = await fetch(`https://price-api.mayan.finance/v3/quote?${qs.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        quotes?: Array<{
          expectedAmountOut?: number;
          minAmountOut?: number;
          etaSeconds?: number;
          type?: string;
        }>;
      };
      const best = json.quotes?.[0];
      if (best && typeof best.expectedAmountOut === "number") {
        quotes.push({
          provider: "mayan-swift",
          sourceChain,
          sourceChainId: cfg.chainId,
          sourceTokenSymbol: tokenSymbol,
          sourceAmountUi: amountUsd,
          destinationChain: "solana",
          destinationAsset: "USDC",
          expectedOutputUi: best.expectedAmountOut,
          minOutputUi: best.minAmountOut ?? best.expectedAmountOut * 0.995,
          bridgeFeeUsd: Math.max(0, Number((amountUsd - best.expectedAmountOut).toFixed(4))),
          estimatedSeconds: best.etaSeconds ?? 10,
          directSettlement: false,
          requiresSecondSettlementStep: true,
          summary: `Mayan ${best.type || "Swift"} bridge (${cfg.name} ${tokenSymbol} → Solana USDC)`,
        });
      }
    }
  } catch {
    // Non-fatal
  }

  // 3. Circle CCTP v2 Fast Transfer fee quote (where supported; BSC does not support CCTP USDC)
  const srcDomain = CCTP_DOMAIN_IDS[sourceChain];
  if (typeof srcDomain === "number") {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5_000);
      const res = await fetch(
        `https://iris-api.circle.com/v2/burn/USDC/fees/${srcDomain}/5?includeRecipientSetup=true`,
        { cache: "no-store", signal: controller.signal }
      );
      clearTimeout(timer);
      if (res.ok) {
        const tiers = (await res.json()) as Array<{
          finalityThreshold?: number;
          minimumFee?: number;
        }>;
        const fastTier = tiers.find((t) => t.finalityThreshold === 1000) ?? tiers[0];
        const feeBps = fastTier?.minimumFee ?? 1;
        const feeUsd = Number(((amountUsd * feeBps) / 10_000).toFixed(4));
        quotes.push({
          provider: "circle-cctp-v2",
          sourceChain,
          sourceChainId: cfg.chainId,
          sourceTokenSymbol: "USDC",
          sourceAmountUi: amountUsd,
          destinationChain: "solana",
          destinationAsset: "USDC",
          expectedOutputUi: Number(Math.max(0, amountUsd - feeUsd).toFixed(4)),
          minOutputUi: Number(Math.max(0, amountUsd - feeUsd).toFixed(4)),
          bridgeFeeUsd: feeUsd,
          estimatedSeconds: sourceChain === "ethereum" ? 20 : 10,
          directSettlement: false,
          requiresSecondSettlementStep: true,
          summary: `Circle CCTP v2 Fast Burn (${cfg.name} USDC → Solana USDC, ~${feeBps} bps)`,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  return quotes;
}
