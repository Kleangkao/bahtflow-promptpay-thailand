"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Coffee,
  Loader2,
  QrCode,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Utensils,
} from "lucide-react";
import { DFLOW_TOKENS } from "@/lib/dflow/swap-engine";
import { DEMO_MAINNET_BALANCES } from "@/lib/dev-preview-fixture";
import {
  deriveRouteExecutionSummary,
  type NormalizedPaymentRoute,
} from "@/lib/payments/funding-planner";
import { CoinGeckoAttributionPill } from "./LandingShared";

interface Scenario {
  id: "coffee" | "lunch" | "market";
  label: string;
  merchant: string;
  thb: number;
  icon: typeof Coffee;
  tag: string;
}

const SCENARIOS: Scenario[] = [
  {
    id: "coffee",
    label: "Morning Coffee",
    merchant: "Roastery Bangkok · PromptPay",
    thb: 95,
    icon: Coffee,
    tag: "Everyday",
  },
  {
    id: "lunch",
    label: "Bangkok Lunch",
    merchant: "Pad Kra Pao & Iced Tea · PromptPay",
    thb: 480,
    icon: Utensils,
    tag: "Most popular",
  },
  {
    id: "market",
    label: "Night Market",
    merchant: "Chatuchak Crafts · PromptPay",
    thb: 1250,
    icon: ShoppingBag,
    tag: "Weekend",
  },
];

interface MarketRates {
  usdcThb: number;
  solUsd: number;
  solThb: number;
  source: "coingecko" | "fallback";
}

const FALLBACK_RATES: MarketRates = {
  usdcThb: 33.85,
  solUsd: 58.59,
  solThb: 1983.27,
  source: "fallback",
};

export function LandingInteractiveDemo({
  theme = "light",
}: {
  theme?: "light" | "dark";
}) {
  const [scenarioId, setScenarioId] = useState<Scenario["id"]>("lunch");
  const [routeMode, setRouteMode] = useState<"usdc-kora" | "sol-dflow">("usdc-kora");
  const [rates, setRates] = useState<MarketRates>(FALLBACK_RATES);
  const [loadingRates, setLoadingRates] = useState(true);

  const [usdcBalance, setUsdcBalance] = useState(DEMO_MAINNET_BALANCES.usdc);
  const [solBalance, setSolBalance] = useState(DEMO_MAINNET_BALANCES.sol);
  const [phase, setPhase] = useState<"review" | "processing" | "receipt">("review");

  useEffect(() => {
    let active = true;
    async function loadMarketData() {
      try {
        const res = await fetch("/api/market-data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "valuate",
            assets: [
              {
                chain: "solana",
                addressOrMint: DFLOW_TOKENS.USDC.mint,
                symbol: "USDC",
                balanceUi: DEMO_MAINNET_BALANCES.usdc,
              },
              {
                chain: "solana",
                addressOrMint: DFLOW_TOKENS.SOL.mint,
                symbol: "SOL",
                balanceUi: DEMO_MAINNET_BALANCES.sol,
              },
            ],
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          fxUsdToThb?: number;
          items?: Array<{
            symbol: string;
            priceUsd: number | null;
            priceThb: number | null;
          }>;
        };
        if (!active) return;
        const solItem = data.items?.find((i) => i.symbol === "SOL");
        const usdcItem = data.items?.find((i) => i.symbol === "USDC");
        const usdcThb = usdcItem?.priceThb ?? data.fxUsdToThb ?? FALLBACK_RATES.usdcThb;
        const solUsd = solItem?.priceUsd ?? FALLBACK_RATES.solUsd;
        const solThb = solItem?.priceThb ?? solUsd * usdcThb;
        setRates({
          usdcThb: Number(usdcThb.toFixed(2)),
          solUsd: Number(solUsd.toFixed(2)),
          solThb: Number(solThb.toFixed(2)),
          source: "coingecko",
        });
      } catch {
        // Keep clean fallback indicator
      } finally {
        if (active) setLoadingRates(false);
      }
    }
    loadMarketData();
    return () => {
      active = false;
    };
  }, []);

  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[1];

  const routeSummary = useMemo(() => {
    // Illustrative quote: 0.45% simulated settlement spread
    const baseTotalUsd = Number(((scenario.thb / rates.usdcThb) * 1.0045).toFixed(2));
    const koraFeeUsd = 0.01;

    const selectedRoute: NormalizedPaymentRoute =
      routeMode === "usdc-kora"
        ? {
            id: "demo-usdc-kora",
            kind: "kora-gasless-solana-usdc",
            recommended: true,
            available: usdcBalance >= baseTotalUsd + koraFeeUsd,
            sourceChain: "solana",
            sourceChainLabel: "Solana",
            sourceWalletAddress: DEMO_MAINNET_BALANCES.walletAddress,
            sourceAssetSymbol: "USDC",
            sourceAssetAddressOrMint: DFLOW_TOKENS.USDC.mint,
            sourceAmountUi: baseTotalUsd,
            destinationChain: "solana",
            destinationSettlementAsset: "USDC",
            destinationWalletOrDeposit: null,
            expectedOutputUsdcOrUsdt: baseTotalUsd,
            minOutputUsdcOrUsdt: baseTotalUsd,
            shortfallUsdc: 0,
            networkFeeUsd: koraFeeUsd,
            bridgeOrSwapFeeUsd: 0,
            providerSettlementFeeUsd: 0.06,
            totalEstimatedCostUsd: Number((baseTotalUsd + koraFeeUsd).toFixed(2)),
            signaturesRequired: 1,
            gasAbstractionMode: "kora-0-sol-spl-gas",
            estimatedDurationLabel: "~2s",
            quoteExpiresAtMs: null,
            routeSummary: "USDC (0 SOL)",
          }
        : {
            id: "demo-sol-dflow",
            kind: "dflow-swap-solana-usdc",
            recommended: false,
            available: solBalance * rates.solUsd >= baseTotalUsd + koraFeeUsd,
            sourceChain: "solana",
            sourceChainLabel: "Solana",
            sourceWalletAddress: DEMO_MAINNET_BALANCES.walletAddress,
            sourceAssetSymbol: "SOL",
            sourceAssetAddressOrMint: DFLOW_TOKENS.SOL.mint,
            sourceAmountUi: Number(((baseTotalUsd + koraFeeUsd) / rates.solUsd).toFixed(4)),
            destinationChain: "solana",
            destinationSettlementAsset: "USDC",
            destinationWalletOrDeposit: null,
            expectedOutputUsdcOrUsdt: baseTotalUsd,
            minOutputUsdcOrUsdt: baseTotalUsd,
            shortfallUsdc: baseTotalUsd,
            networkFeeUsd: koraFeeUsd,
            bridgeOrSwapFeeUsd: 0.06,
            providerSettlementFeeUsd: 0.06,
            totalEstimatedCostUsd: Number((baseTotalUsd + koraFeeUsd).toFixed(2)),
            signaturesRequired: 1,
            gasAbstractionMode: "kora-0-sol-spl-gas",
            estimatedDurationLabel: "~4s",
            quoteExpiresAtMs: null,
            routeSummary: "SOL → USDC (DFlow)",
          };

    const estSolToConvert =
      routeMode === "sol-dflow"
        ? Number(((baseTotalUsd + koraFeeUsd) / rates.solUsd).toFixed(4))
        : 0;
    const estSwapOutUsdc =
      routeMode === "sol-dflow" ? Number((baseTotalUsd + koraFeeUsd).toFixed(2)) : 0;

    return deriveRouteExecutionSummary({
      selectedRoute,
      baseTotalUsd,
      solBalance,
      spendableUsdc: usdcBalance,
      shortfall: routeMode === "sol-dflow" ? baseTotalUsd : 0,
      estSolToConvert,
      estSwapOutUsdc,
    });
  }, [scenario.thb, rates, routeMode, usdcBalance, solBalance]);

  const portfolioThb = useMemo(() => {
    return usdcBalance * rates.usdcThb + solBalance * rates.solThb;
  }, [usdcBalance, solBalance, rates]);

  function handleSimulatePay() {
    if (phase !== "review") return;
    setPhase("processing");
    window.setTimeout(() => {
      setUsdcBalance(Number(routeSummary.expectedRemainingUsdc.toFixed(2)));
      setSolBalance(Number(routeSummary.expectedRemainingSol.toFixed(4)));
      setPhase("receipt");
    }, 650);
  }

  function handleReset() {
    setUsdcBalance(DEMO_MAINNET_BALANCES.usdc);
    setSolBalance(DEMO_MAINNET_BALANCES.sol);
    setPhase("review");
  }

  const isDark = theme === "dark";

  return (
    <div
      className={`rounded-[28px] p-5 sm:p-8 shadow-[0_16px_44px_rgba(0,0,0,0.08)] border ${
        isDark
          ? "bg-[#141414] text-white border-white/10"
          : "bg-white text-[#111111] border-black/6"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-current/10">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-3 py-1 text-[11px] font-semibold text-[#111111]">
            <Sparkles className="h-3 w-3" />
            Interactive Preview · Simulated Payment
          </span>
          <h3 className="mt-2.5 text-xl sm:text-2xl font-semibold tracking-[-0.02em]">
            Try a Thai PromptPay payment right here
          </h3>
        </div>
        <CoinGeckoAttributionPill dark={isDark} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        {/* Left column: scenario + wallet + route */}
        <div className="lg:col-span-6 space-y-5">
          <div>
            <p
              className={`text-xs font-medium uppercase tracking-[0.06em] ${
                isDark ? "text-white/60" : "text-[#6B7280]"
              }`}
            >
              1. Pick an everyday Thai payment
            </p>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {SCENARIOS.map((item) => {
                const Icon = item.icon;
                const active = item.id === scenarioId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setScenarioId(item.id);
                      if (phase === "receipt") setPhase("review");
                    }}
                    className={`rounded-2xl p-3 text-left transition-transform duration-150 ease-out active:scale-[0.96] border ${
                      active
                        ? "bg-[#FFDD00] text-[#111111] border-[#FFDD00] shadow-sm"
                        : isDark
                          ? "bg-white/6 text-white border-white/10 hover:bg-white/10"
                          : "bg-[#FAF9F2] text-[#111111] border-black/6 hover:bg-[#F3F1E6]"
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                    <div className="mt-2 text-xs font-medium leading-tight">
                      {item.label}
                    </div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums">
                      ฿{item.thb.toLocaleString("en-US")}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p
              className={`text-xs font-medium uppercase tracking-[0.06em] ${
                isDark ? "text-white/60" : "text-[#6B7280]"
              }`}
            >
              2. Choose how you want to fund it
            </p>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setRouteMode("usdc-kora");
                  if (phase === "receipt") setPhase("review");
                }}
                className={`rounded-2xl p-3.5 text-left transition-transform duration-150 ease-out active:scale-[0.96] border ${
                  routeMode === "usdc-kora"
                    ? isDark
                      ? "bg-white text-[#111111] border-white"
                      : "bg-[#111111] text-white border-[#111111]"
                    : isDark
                      ? "bg-white/6 text-white border-white/10 hover:bg-white/10"
                      : "bg-[#FAF9F2] text-[#111111] border-black/6 hover:bg-[#F3F1E6]"
                }`}
              >
                <div className="text-xs font-semibold">Direct USDC · 0 SOL gas</div>
                <div className="mt-1 text-[11px] opacity-75">
                  Candide Kora covers Solana gas in USDC
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRouteMode("sol-dflow");
                  if (phase === "receipt") setPhase("review");
                }}
                className={`rounded-2xl p-3.5 text-left transition-transform duration-150 ease-out active:scale-[0.96] border ${
                  routeMode === "sol-dflow"
                    ? isDark
                      ? "bg-white text-[#111111] border-white"
                      : "bg-[#111111] text-white border-[#111111]"
                    : isDark
                      ? "bg-white/6 text-white border-white/10 hover:bg-white/10"
                      : "bg-[#FAF9F2] text-[#111111] border-black/6 hover:bg-[#F3F1E6]"
                }`}
              >
                <div className="text-xs font-semibold">SOL → USDC · DFlow</div>
                <div className="mt-1 text-[11px] opacity-75">
                  Auto-converts SOL + 0-SOL gas via Kora
                </div>
              </button>
            </div>
          </div>

          {/* Live CoinGecko Valuation Snapshot */}
          <div
            className={`rounded-2xl p-4 ${
              isDark ? "bg-white/6" : "bg-[#FAF9F2]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className={isDark ? "text-white/70" : "text-[#6B7280]"}>
                Demo spending power ({loadingRates ? "loading…" : rates.source === "coingecko" ? "live CoinGecko" : "indicative"})
              </span>
              <span className="font-semibold tabular-nums">
                ≈ ฿{portfolioThb.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span>
                <strong>{usdcBalance.toFixed(2)}</strong> USDC{" "}
                <span className="opacity-65">(1 USDC ≈ ฿{rates.usdcThb.toFixed(2)})</span>
              </span>
              <span>
                <strong>{solBalance.toFixed(4)}</strong> SOL{" "}
                <span className="opacity-65">(1 SOL ≈ ${rates.solUsd.toFixed(2)})</span>
              </span>
            </div>
          </div>
        </div>

        {/* Right column: Review / Receipt card */}
        <div className="lg:col-span-6">
          <div
            className={`h-full rounded-[24px] p-5 sm:p-6 flex flex-col justify-between ${
              isDark
                ? "bg-[#FAF9F2] text-[#111111]"
                : "bg-[#FAF9F2] text-[#111111] border border-black/6"
            }`}
          >
            {phase === "receipt" ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#10B981]/15 px-3 py-1 text-xs font-medium text-[#047857]">
                    <Check className="h-3.5 w-3.5" />
                    Simulated Receipt · Not a Real Payment
                  </span>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5563] hover:text-[#111111]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>

                <div>
                  <p className="text-xs text-[#6B7280]">{scenario.merchant}</p>
                  <p className="mt-1 text-3xl font-semibold tracking-[-0.02em] tabular-nums">
                    ฿{scenario.thb.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                  </p>
                </div>

                <div className="rounded-2xl bg-white p-4 space-y-2 text-xs divide-y divide-black/6">
                  <div className="flex justify-between pb-2">
                    <span className="text-[#6B7280]">Total paid (simulated)</span>
                    <span className="font-semibold tabular-nums">
                      ${routeSummary.authorizedTotalUsd.toFixed(2)} USDC
                    </span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-[#6B7280]">Gas method</span>
                    <span className="font-medium">{routeSummary.gasMethodLabel}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-[#6B7280]">Network fee</span>
                    <span className="font-medium tabular-nums">
                      {routeSummary.networkFeeLabel}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-[#6B7280]">Updated demo balance</span>
                    <span className="font-semibold tabular-nums">
                      {usdcBalance.toFixed(2)} USDC · {solBalance.toFixed(4)} SOL
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href="/preview"
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#FFDD00] px-5 py-3 text-sm font-semibold text-[#111111] transition-transform duration-150 ease-out active:scale-[0.96]"
                  >
                    Try full QR scanner in /preview
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280]">
                    <QrCode className="h-3.5 w-3.5 text-[#111111]" />
                    Illustrative PromptPay Review
                  </span>
                  <span className="rounded-full bg-[#111111]/8 px-2.5 py-0.5 text-[11px] font-medium text-[#111111]">
                    Simulation
                  </span>
                </div>

                <div>
                  <p className="text-xs text-[#6B7280]">{scenario.merchant}</p>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <p className="text-3xl font-semibold tracking-[-0.02em] tabular-nums">
                      ฿{scenario.thb.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </p>
                    <p className="text-base font-semibold text-[#111111] tabular-nums">
                      ≈ ${routeSummary.authorizedTotalUsd.toFixed(2)} USDC
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-4 space-y-2 text-xs divide-y divide-black/6">
                  <div className="flex justify-between pb-2">
                    <span className="text-[#6B7280]">Funding route</span>
                    <span className="font-medium">
                      {routeMode === "usdc-kora" ? "Direct USDC" : "SOL → USDC (DFlow)"}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-[#6B7280]">Gas method</span>
                    <span className="font-medium">{routeSummary.gasMethodLabel}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-[#6B7280]">Network fee</span>
                    <span className="font-medium tabular-nums">
                      {routeSummary.networkFeeLabel}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSimulatePay}
                  disabled={phase === "processing"}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#FFDD00] px-5 py-3.5 text-sm font-semibold text-[#111111] shadow-sm transition-transform duration-150 ease-out active:scale-[0.96] disabled:opacity-70"
                >
                  {phase === "processing" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Simulating PromptPay confirmation…
                    </>
                  ) : (
                    <>
                      Simulate ฿{scenario.thb.toLocaleString("en-US")} Payment
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
                <p className="text-[11px] leading-relaxed text-[#6B7280] text-center">
                  Market valuations come from CoinGecko. Checkout quotes &amp; receipts here are simulated with no real funds.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
