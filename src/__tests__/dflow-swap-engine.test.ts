import { describe, expect, it, beforeEach } from "vitest";
import {
  DFLOW_TOKENS,
  acquireConversionLock,
  assertValidConvertibleMint,
  clearPendingConversion,
  isAssetEligibleForAutoConvert,
  isDFlowQuoteExpired,
  loadPendingConversion,
  releaseConversionLock,
  resetConversionLocksForTest,
  savePendingConversion,
  validateDFlowConversion,
  type DFlowQuote,
  type DiscoveredSolanaAsset,
  type PendingConversionState,
} from "@/lib/dflow/swap-engine";

function makeQuote(overrides: Partial<DFlowQuote> = {}): DFlowQuote {
  return {
    inputSymbol: "SOL",
    inputMint: DFLOW_TOKENS.SOL.mint,
    inputAmountAtomic: "100000000",
    inputAmountUi: 0.1,
    outputSymbol: "USDC",
    outputMint: DFLOW_TOKENS.USDC.mint,
    outAmountAtomic: "7250000",
    estimatedUsdc: 7.25,
    minOutAmountAtomic: "7200000",
    minExpectedUsdc: 7.2,
    slippageBps: 50,
    priceImpactPct: 0.01,
    estimatedNetworkFeeSol: 0.000005,
    routeSummary: "Deriverse",
    transactionVersion: "v0",
    lastValidBlockHeight: 12345678,
    unsignedTransactionBase64: "AQAA",
    apiTier: "dev-public",
    environment: "mainnet-readonly",
    quotedAtMs: Date.now(),
    ...overrides,
  };
}

describe("Shared DFlow Swap Engine", () => {
  beforeEach(() => {
    resetConversionLocksForTest();
  });

  it("allows arbitrary valid Solana mints and blocks USDC, frozen, or illiquid assets", () => {
    // Arbitrary valid Solana SPL mint (e.g. BONK) is allowed when eligible
    const bonkMint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
    expect(() => assertValidConvertibleMint(bonkMint)).not.toThrow();
    expect(() => assertValidConvertibleMint(DFLOW_TOKENS.USDC.mint)).toThrow(/already spendable/i);

    const bonkQuote = makeQuote({ inputSymbol: "BONK", inputMint: bonkMint, priceImpactPct: 0.4 });
    expect(() =>
      validateDFlowConversion({ quote: bonkQuote, availableSourceUi: 100 })
    ).not.toThrow();

    // Frozen token account rejected
    expect(() =>
      validateDFlowConversion({ quote: bonkQuote, availableSourceUi: 100, isFrozen: true })
    ).toThrow(/frozen/i);

    // Illiquid / high price-impact route rejected
    const illiquidQuote = makeQuote({ inputSymbol: "BONK", inputMint: bonkMint, priceImpactPct: 12.5 });
    expect(() =>
      validateDFlowConversion({ quote: illiquidQuote, availableSourceUi: 100 })
    ).toThrow(/illiquid/i);

    // Asset eligibility helper filters frozen, zero-balance, and illiquid tokens
    const eligibleAsset: DiscoveredSolanaAsset = {
      mint: bonkMint,
      symbol: "BONK",
      name: "Bonk",
      decimals: 5,
      balanceUi: 500000,
      isNativeSol: false,
      isFrozen: false,
      eligible: true,
      priceImpactPct: 0.2,
    };
    expect(isAssetEligibleForAutoConvert(eligibleAsset)).toBe(true);
    expect(isAssetEligibleForAutoConvert({ ...eligibleAsset, isFrozen: true })).toBe(false);
    expect(isAssetEligibleForAutoConvert({ ...eligibleAsset, priceImpactPct: 8 })).toBe(false);
    expect(isAssetEligibleForAutoConvert({ ...eligibleAsset, eligible: false })).toBe(false);
  });

  it("rejects insufficient source balance", () => {
    const q = makeQuote({ inputSymbol: "SOL", inputAmountUi: 0.5 });
    expect(() =>
      validateDFlowConversion({ quote: q, availableSourceUi: 0.25 })
    ).toThrow(/Insufficient SOL balance/i);
  });

  it("rejects excessive slippage and shortfall under-coverage", () => {
    const highSlip = makeQuote({ slippageBps: 350 });
    expect(() =>
      validateDFlowConversion({ quote: highSlip, availableSourceUi: 1 })
    ).toThrow(/Slippage .* exceeds safety limit/i);

    const underShortfall = makeQuote({ minExpectedUsdc: 4.8 });
    expect(() =>
      validateDFlowConversion({
        quote: underShortfall,
        availableSourceUi: 1,
        requiredShortfallUsdc: 5.0,
      })
    ).toThrow(/does not cover shortfall/i);
  });

  it("detects and rejects expired quotes", () => {
    const now = 1_700_000_000_000;
    const stale = makeQuote({ quotedAtMs: now - 60_000 });
    expect(isDFlowQuoteExpired(stale, now)).toBe(true);
    expect(() =>
      validateDFlowConversion({ quote: stale, availableSourceUi: 1, nowMs: now })
    ).toThrow(/expired/i);

    const fresh = makeQuote({ quotedAtMs: now - 10_000 });
    expect(isDFlowQuoteExpired(fresh, now)).toBe(false);
    expect(() =>
      validateDFlowConversion({ quote: fresh, availableSourceUi: 1, nowMs: now })
    ).not.toThrow();
  });

  it("enforces per-payment conversion caps", () => {
    const q = makeQuote({ minExpectedUsdc: 32.5 });
    expect(() =>
      validateDFlowConversion({
        quote: q,
        availableSourceUi: 2,
        maxPerPaymentUsd: 25,
      })
    ).toThrow(/exceeds your per-payment cap/i);
  });

  it("prevents duplicate concurrent conversion execution", () => {
    acquireConversionLock("conv-123");
    expect(() => acquireConversionLock("conv-123")).toThrow(/already in progress/i);
    releaseConversionLock("conv-123");
    expect(() => acquireConversionLock("conv-123")).not.toThrow();
  });

  it("persists and clears interrupted conversion state for safe recovery", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };

    const pending: PendingConversionState = {
      idempotencyKey: "conv-recover-1",
      inputSymbol: "SOL",
      inputAmountUi: 0.15,
      expectedUsdc: 10.8,
      status: "uncertain",
      createdAtMs: 1_700_000_000_000,
    };

    savePendingConversion(storage, pending);
    const loaded = loadPendingConversion(storage);
    expect(loaded).toEqual(pending);

    clearPendingConversion(storage);
    expect(loadPendingConversion(storage)).toBeNull();
  });
});
