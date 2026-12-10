"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";

function formatUsd(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatThb(n: number, decimals = 0): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
import type {
  AssetChartResponse,
  AssetMarketDetailsResponse,
  AssetValuationInput,
  ChartRange,
  PortfolioValuationResponse,
  ValuatedAsset,
} from "@/lib/market-data/coingecko";
import type { DiscoveredSolanaAsset } from "@/lib/dflow/swap-engine";
import { DFLOW_TOKENS } from "@/lib/dflow/swap-engine";
import type { Locale } from "@/lib/i18n";

interface AssetsPortfolioSectionProps {
  spendableUsdc: number;
  solBalance: number;
  discoveredAssets: DiscoveredSolanaAsset[];
  evmBalances?: Array<{
    chain: "base" | "bsc";
    addressOrMint: string;
    symbol: string;
    name: string;
    decimals: number;
    balanceUi: number;
    spendableForPromptPay?: boolean;
  }>;
  onBack: () => void;
  onOpenAddFunds: () => void;
  onOpenConvert: (mint?: string) => void;
  onOpenScanPay: () => void;
  onValuationLoaded?: (val: PortfolioValuationResponse) => void;
  initialAssetSymbol?: string | null;
  initialValuation?: PortfolioValuationResponse | null;
  isTab?: boolean;
  locale?: Locale;
}

const EMPTY_EVM_BALANCES: NonNullable<AssetsPortfolioSectionProps["evmBalances"]> = [];

const FALLBACK_LOGOS: Record<string, string> = {
  USDC: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
  USDT: "https://assets.coingecko.com/coins/images/325/small/Tether.png",
  SOL: "https://assets.coingecko.com/coins/images/4128/small/solana.png",
  JUP: "https://assets.coingecko.com/coins/images/34188/small/jup.png",
  ETH: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
  BNB: "https://assets.coingecko.com/coins/images/825/small/bnb-icon2_2x.png",
};

const CHAIN_DISPLAY_NAME: Record<string, string> = {
  solana: "Solana",
  base: "Base",
  bsc: "BNB Chain",
  ethereum: "Ethereum",
  arbitrum: "Arbitrum",
  polygon: "Polygon",
};

function TokenAvatar({
  logoUrl,
  symbol,
}: {
  logoUrl: string | null;
  symbol: string;
  chain?: string;
}) {
  const [imgErr, setImgErr] = useState(false);
  const resolved = !imgErr ? logoUrl || FALLBACK_LOGOS[symbol.toUpperCase()] || null : null;

  return (
    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] ring-1 ring-black/[0.04]">
      {resolved ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolved}
          alt={symbol}
          className="h-6.5 w-6.5 rounded-full object-contain"
          onError={() => setImgErr(true)}
        />
      ) : (
        <span className="text-xs font-semibold text-[#111111]">
          {symbol.slice(0, 3).toUpperCase()}
        </span>
      )}
    </div>
  );
}

function InteractivePriceChart({
  chart,
  onScrub,
}: {
  chart: AssetChartResponse;
  onScrub: (point: { priceUsd: number; timestampMs: number } | null) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);

  const { points, minUsd, maxUsd } = chart;
  if (!chart.available || points.length < 2 || minUsd === null || maxUsd === null) {
    return (
      <div className="flex h-36 items-center justify-center rounded-2xl bg-[#FAF9F2] px-4 text-center text-xs text-[#6B7280]">
        {chart.unavailableReason || "Historical price chart unavailable for this asset."}
      </div>
    );
  }

  const width = 310;
  const height = 128;
  const padY = 14;
  const mid = (minUsd + maxUsd) / 2 || 1;
  const rawRelSpan = (maxUsd - minUsd) / mid;
  // Calm scaling for pegged stablecoins so sub-cent noise doesn't look volatile
  const isTightPeg = rawRelSpan < 0.005;
  const domainMin = isTightPeg ? mid * 0.995 : minUsd;
  const domainMax = isTightPeg ? mid * 1.005 : maxUsd;
  const span = Math.max(domainMax - domainMin, 1e-8);

  const coords = points.map((p, idx) => {
    const x = (idx / (points.length - 1)) * width;
    const y = height - padY - ((p.priceUsd - domainMin) / span) * (height - padY * 2);
    return { x, y, p };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${width},${height} L0,${height} Z`;
  const isUp = (chart.changePctInRange ?? 0) >= 0;
  const strokeColor = isTightPeg ? "#111111" : isUp ? "#059669" : "#E11D48";

  const handlePointer = (clientX: number) => {
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(relX * (coords.length - 1));
    setScrubIdx(idx);
    onScrub(coords[idx]?.p ?? null);
  };

  const activeCoord = scrubIdx !== null ? coords[scrubIdx] : null;
  const fmtBound = (n: number) => (n < 0.01 ? n.toFixed(6) : isTightPeg ? n.toFixed(4) : n.toFixed(2));

  return (
    <div className="rounded-2xl bg-[#FAF9F2] p-3 select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="h-32 w-full overflow-visible touch-none cursor-crosshair"
        role="img"
        aria-label="Historical price chart"
        onPointerDown={(e) => handlePointer(e.clientX)}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === "mouse") handlePointer(e.clientX);
        }}
        onPointerLeave={() => {
          setScrubIdx(null);
          onScrub(null);
        }}
        onPointerUp={() => {
          setScrubIdx(null);
          onScrub(null);
        }}
      >
        <defs>
          <linearGradient id="bfChartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity={isTightPeg ? "0.08" : "0.18"} />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#bfChartFill)" />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {activeCoord && (
          <>
            <line
              x1={activeCoord.x}
              y1={0}
              x2={activeCoord.x}
              y2={height}
              stroke="#111111"
              strokeOpacity="0.2"
              strokeDasharray="3 3"
            />
            <circle cx={activeCoord.x} cy={activeCoord.y} r="4.5" fill="#FFDD00" stroke="#111111" strokeWidth="2" />
          </>
        )}
      </svg>
      <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-[#6B7280]">
        <span>Low ${fmtBound(minUsd)}</span>
        <span>High ${fmtBound(maxUsd)}</span>
      </div>
    </div>
  );
}

export function AssetsPortfolioSection({
  spendableUsdc,
  solBalance,
  discoveredAssets,
  evmBalances = EMPTY_EVM_BALANCES,
  onBack,
  onOpenAddFunds,
  onOpenConvert,
  onOpenScanPay,
  onValuationLoaded,
  initialAssetSymbol = null,
  initialValuation = null,
  isTab = false,
  locale = "en",
}: AssetsPortfolioSectionProps) {
  const isTh = locale === "th";
  const [valuation, setValuation] = useState<PortfolioValuationResponse | null>(initialValuation);
  const [loading, setLoading] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<ValuatedAsset | null>(null);
  const [chartRange, setChartRange] = useState<ChartRange>("7D");
  const [chartData, setChartData] = useState<AssetChartResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [assetDetails, setAssetDetails] = useState<AssetMarketDetailsResponse | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [scrubPoint, setScrubPoint] = useState<{ priceUsd: number; timestampMs: number } | null>(null);
  const [showTechMeta, setShowTechMeta] = useState(false);
  const [assetSearch, setAssetSearch] = useState("");
  const [networkFilter, setNetworkFilter] = useState<"all" | "solana" | "base" | "bsc">("all");

  const valuationInputs = useMemo<AssetValuationInput[]>(() => {
    const items: AssetValuationInput[] = [
      {
        chain: "solana",
        addressOrMint: DFLOW_TOKENS.USDC.mint,
        symbol: "USDC",
        name: "USD Coin",
        decimals: 6,
        balanceUi: spendableUsdc,
        tokenStandard: "spl",
        isNativeStablecoin: true,
        isVerified: true,
        spendableForPromptPay: true,
        fallbackLogoUrl: FALLBACK_LOGOS.USDC,
      },
    ];

    const hasSolInDiscovered = discoveredAssets.some(
      (a) => a.isNativeSol || a.mint === DFLOW_TOKENS.SOL.mint
    );
    if (!hasSolInDiscovered) {
      items.push({
        chain: "solana",
        addressOrMint: "native",
        symbol: "SOL",
        name: "Solana",
        decimals: 9,
        balanceUi: Math.max(0, solBalance),
        tokenStandard: "native",
        isVerified: true,
        spendableForPromptPay: false,
        fallbackLogoUrl: FALLBACK_LOGOS.SOL,
      });
    }

    const hasUsdtInDiscovered = discoveredAssets.some((a) => a.mint === DFLOW_TOKENS.USDT.mint);
    if (!hasUsdtInDiscovered) {
      items.push({
        chain: "solana",
        addressOrMint: DFLOW_TOKENS.USDT.mint,
        symbol: "USDT",
        name: "Tether USD",
        decimals: 6,
        balanceUi: 0,
        tokenStandard: "spl",
        isNativeStablecoin: true,
        isVerified: true,
        spendableForPromptPay: true,
        fallbackLogoUrl: FALLBACK_LOGOS.USDT,
      });
    }

    for (const asset of discoveredAssets) {
      if (asset.mint === DFLOW_TOKENS.USDC.mint) continue;
      items.push({
        chain: "solana",
        addressOrMint: asset.isNativeSol ? "native" : asset.mint,
        symbol: asset.symbol,
        name: asset.name,
        decimals: asset.decimals,
        balanceUi: asset.balanceUi,
        tokenStandard: asset.isNativeSol ? "native" : asset.tokenStandard ?? "spl",
        isNativeStablecoin: asset.mint === DFLOW_TOKENS.USDT.mint,
        isVerified: asset.eligible,
        isFrozen: asset.isFrozen,
        spendableForPromptPay: asset.mint === DFLOW_TOKENS.USDT.mint && !asset.isFrozen,
        fallbackLogoUrl: FALLBACK_LOGOS[asset.symbol.toUpperCase()] ?? null,
      });
    }

    for (const evm of evmBalances) {
      if (evm.balanceUi <= 0) continue;
      items.push({
        chain: evm.chain,
        addressOrMint: evm.addressOrMint,
        symbol: evm.symbol,
        name: evm.name,
        decimals: evm.decimals,
        balanceUi: evm.balanceUi,
        tokenStandard: "erc20",
        isNativeStablecoin: evm.symbol === "USDC" || evm.symbol === "USDT",
        isVerified: true,
        spendableForPromptPay: Boolean(evm.spendableForPromptPay),
        fallbackLogoUrl: FALLBACK_LOGOS[evm.symbol.toUpperCase()] ?? null,
      });
    }

    const hasEth = items.some((i) => i.symbol.toUpperCase() === "ETH");
    if (!hasEth) {
      items.push({
        chain: "base",
        addressOrMint: "native",
        symbol: "ETH",
        name: "Ethereum",
        decimals: 18,
        balanceUi: 0,
        tokenStandard: "native",
        isVerified: true,
        spendableForPromptPay: false,
        fallbackLogoUrl: FALLBACK_LOGOS.ETH,
      });
    }

    const hasBnb = items.some((i) => i.symbol.toUpperCase() === "BNB");
    if (!hasBnb) {
      items.push({
        chain: "bsc",
        addressOrMint: "native",
        symbol: "BNB",
        name: "BNB",
        decimals: 18,
        balanceUi: 0,
        tokenStandard: "native",
        isVerified: true,
        spendableForPromptPay: false,
        fallbackLogoUrl: FALLBACK_LOGOS.BNB,
      });
    }

    return items;
  }, [spendableUsdc, solBalance, discoveredAssets, evmBalances]);

  const valuationKey = useMemo(
    () => valuationInputs.map((a) => `${a.chain}:${a.addressOrMint}:${a.balanceUi}`).join("|"),
    [valuationInputs]
  );

  const fetchValuation = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/market-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "valuate", assets: valuationInputs }),
      });
      if (res.ok) {
        const data = (await res.json()) as PortfolioValuationResponse;
        setValuation(data);
        onValuationLoaded?.(data);
      }
    } catch {
      // Non-blocking: on-chain balances stay visible
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valuationKey]);

  const lastValuationKeyRef = useRef<string | null>(initialValuation ? valuationKey : null);

  useEffect(() => {
    if (lastValuationKeyRef.current === valuationKey && valuation) {
      return;
    }
    lastValuationKeyRef.current = valuationKey;
    fetchValuation();
  }, [fetchValuation, valuationKey, valuation]);

  const autoSelectedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialAssetSymbol || autoSelectedRef.current === initialAssetSymbol) return;
    const match = (valuation?.assets ?? []).find(
      (a) => a.symbol.toUpperCase() === initialAssetSymbol.toUpperCase()
    );
    if (match) {
      autoSelectedRef.current = initialAssetSymbol;
      setSelectedAsset(match);
    }
  }, [initialAssetSymbol, valuation]);

  useEffect(() => {
    if (!selectedAsset) {
      setAssetDetails(null);
      return;
    }
    let active = true;
    setDetailsLoading(true);
    fetch("/api/market-data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "details",
        chain: selectedAsset.chain,
        addressOrMint: selectedAsset.addressOrMint,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: AssetMarketDetailsResponse | null) => {
        if (active) setAssetDetails(d);
      })
      .catch(() => {
        if (active) setAssetDetails(null);
      })
      .finally(() => {
        if (active) setDetailsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedAsset]);

  useEffect(() => {
    if (!selectedAsset) {
      setChartData(null);
      setScrubPoint(null);
      return;
    }
    let active = true;
    setChartLoading(true);
    setScrubPoint(null);
    fetch("/api/market-data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "chart",
        chain: selectedAsset.chain,
        addressOrMint: selectedAsset.addressOrMint,
        range: chartRange,
      }),
    })
      .then((r) => r.json())
      .then((d: AssetChartResponse) => {
        if (active) setChartData(d);
      })
      .catch(() => {
        if (active) setChartData(null);
      })
      .finally(() => {
        if (active) setChartLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedAsset, chartRange]);

  const displayedAssets: ValuatedAsset[] = useMemo(() => {
    const raw =
      valuation?.assets ??
      valuationInputs.map((a) => ({
        ...a,
        coingeckoId: null,
        logoUrl: a.fallbackLogoUrl ?? FALLBACK_LOGOS[a.symbol.toUpperCase()] ?? null,
        usdPrice: null,
        thbPrice: null,
        usdValue: null,
        thbValue: null,
        change24hPct: null,
        priceStatus: "unavailable" as const,
        priceUpdatedAtIso: null,
        source: "unavailable" as const,
      }));
    const q = assetSearch.trim().toLowerCase();
    return [...raw]
      .filter((a) => {
        if (networkFilter !== "all" && a.chain !== networkFilter) {
          return false;
        }
        if (!q) return true;
        return (
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.chain.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (Boolean(a.spendableForPromptPay) !== Boolean(b.spendableForPromptPay)) {
          return a.spendableForPromptPay ? -1 : 1;
        }
        return (b.usdValue ?? -1) - (a.usdValue ?? -1);
      });
  }, [valuation, valuationInputs, assetSearch, networkFilter]);

  const allocationSlices = useMemo(() => {
    const raw = valuation?.assets ?? [];
    const total = raw.reduce((s, a) => s + (a.usdValue ?? 0), 0);
    if (total <= 0) return null;
    const spendable = raw
      .filter((a) => a.spendableForPromptPay)
      .reduce((s, a) => s + (a.usdValue ?? 0), 0);
    const sol = raw
      .filter((a) => !a.spendableForPromptPay && a.symbol === "SOL")
      .reduce((s, a) => s + (a.usdValue ?? 0), 0);
    const other = Math.max(0, total - spendable - sol);
    return {
      spendablePct: Math.round((spendable / total) * 100),
      solPct: Math.round((sol / total) * 100),
      otherPct: Math.max(0, 100 - Math.round((spendable / total) * 100) - Math.round((sol / total) * 100)),
    };
  }, [valuation]);

  if (selectedAsset) {
    const canConvert =
      selectedAsset.chain === "solana" &&
      selectedAsset.symbol !== "USDC" &&
      selectedAsset.balanceUi > 0 &&
      !selectedAsset.isFrozen;

    const activeDisplayPrice = scrubPoint ? scrubPoint.priceUsd : selectedAsset.usdPrice;
    const activeChangePct = scrubPoint ? null : chartData?.changePctInRange ?? selectedAsset.change24hPct;

    return (
      <div className={`flex flex-1 flex-col justify-between bg-[#FAF9F2] px-5 pt-4 ${isTab ? "overflow-y-auto pb-24" : "pb-6"}`}>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Back to Assets"
              onClick={() => {
                setSelectedAsset(null);
                setShowTechMeta(false);
                setScrubPoint(null);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] active:scale-[0.96]"
            >
              <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
            </button>
            <span className="text-sm font-semibold text-[#111111]">{selectedAsset.symbol}</span>
            <div className="w-10" />
          </div>

          <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <TokenAvatar
                  logoUrl={selectedAsset.logoUrl}
                  symbol={selectedAsset.symbol}
                  chain={selectedAsset.chain}
                />
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-[#111111]">
                    {selectedAsset.name}
                  </p>
                  <p className="text-xs text-[#6B7280]">
                    {CHAIN_DISPLAY_NAME[selectedAsset.chain] ?? selectedAsset.chain}
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  selectedAsset.spendableForPromptPay
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-[#FAF9F2] text-[#6B7280]"
                }`}
              >
                {selectedAsset.spendableForPromptPay ? "PromptPay ready" : "Auto-convert"}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <div>
                <p className="text-2xl font-semibold tabular-nums text-[#111111]">
                  {activeDisplayPrice !== null
                    ? `$${activeDisplayPrice < 0.01 ? activeDisplayPrice.toFixed(6) : activeDisplayPrice.toFixed(activeDisplayPrice < 2 ? 4 : 2)}`
                    : "Price unavailable"}
                </p>
                <p className="text-[11px] text-[#6B7280]">
                  {scrubPoint
                    ? new Date(scrubPoint.timestampMs).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Indicative market price"}
                </p>
              </div>
              {activeChangePct !== null && (
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${
                    Math.abs(activeChangePct) < 0.01
                      ? "bg-[#FAF9F2] text-[#6B7280]"
                      : activeChangePct > 0
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {Math.abs(activeChangePct) < 0.01
                    ? `0.00% (${chartRange})`
                    : `${activeChangePct > 0 ? "+" : ""}${activeChangePct.toFixed(2)}% (${chartRange})`}
                </span>
              )}
            </div>

            <div className="space-y-2.5">
              {chartLoading ? (
                <div className="h-36 rounded-2xl bg-[#FAF9F2] animate-pulse" />
              ) : chartData ? (
                <InteractivePriceChart chart={chartData} onScrub={setScrubPoint} />
              ) : (
                <div className="flex h-36 items-center justify-center rounded-2xl bg-[#FAF9F2] text-xs text-[#6B7280]">
                  Market chart unavailable
                </div>
              )}

              <div className="flex items-center justify-center gap-1.5">
                {(["24H", "7D", "30D", "1Y"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setChartRange(r)}
                    className={`rounded-full px-3.5 py-1 text-[11px] font-medium transition-colors ${
                      chartRange === r
                        ? "bg-[#111111] text-white"
                        : "bg-[#FAF9F2] text-[#6B7280] hover:text-[#111111]"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-[#FAF9F2] px-4 py-3">
              <div>
                <p className="text-[11px] text-[#6B7280]">Your balance</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#111111]">
                  {selectedAsset.balanceUi.toFixed(selectedAsset.balanceUi < 1 ? 4 : 2)}{" "}
                  {selectedAsset.symbol}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-[#6B7280]">Estimated value</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#111111]">
                  {selectedAsset.usdValue !== null ? `$${formatUsd(selectedAsset.usdValue)}` : "—"}
                  {selectedAsset.thbValue !== null ? ` · ฿${formatThb(selectedAsset.thbValue)}` : ""}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onOpenAddFunds}
                className="rounded-full bg-[#FAF9F2] py-2.5 text-xs font-medium text-[#111111] active:scale-[0.97]"
              >
                Add funds
              </button>
              <button
                type="button"
                disabled={!canConvert}
                onClick={() =>
                  onOpenConvert(
                    selectedAsset.addressOrMint === "native"
                      ? DFLOW_TOKENS.SOL.mint
                      : selectedAsset.addressOrMint
                  )
                }
                className="rounded-full bg-[#FAF9F2] py-2.5 text-xs font-medium text-[#111111] disabled:opacity-40 active:scale-[0.97]"
              >
                Convert
              </button>
              <button
                type="button"
                onClick={onOpenScanPay}
                className="rounded-full bg-[#FFDD00] py-2.5 text-xs font-semibold text-[#111111] active:scale-[0.97]"
              >
                Pay
              </button>
            </div>

            {detailsLoading && !assetDetails && (
              <div className="grid grid-cols-2 gap-2">
                <div className="h-14 rounded-2xl bg-[#FAF9F2] animate-pulse" />
                <div className="h-14 rounded-2xl bg-[#FAF9F2] animate-pulse" />
              </div>
            )}

            {assetDetails?.available && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-2xl bg-[#FAF9F2] px-3.5 py-2.5">
                    <p className="text-[10px] font-medium text-[#6B7280]">Market Cap</p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#111111]">
                      {assetDetails.marketCapUsd !== null
                        ? new Intl.NumberFormat("en-US", {
                            style: "currency",
                            currency: "USD",
                            notation: "compact",
                            maximumFractionDigits: 2,
                          }).format(assetDetails.marketCapUsd)
                        : "—"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#FAF9F2] px-3.5 py-2.5">
                    <p className="text-[10px] font-medium text-[#6B7280]">Market Rank</p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#111111]">
                      {assetDetails.marketCapRank !== null ? `#${assetDetails.marketCapRank}` : "—"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#FAF9F2] px-3.5 py-2.5">
                    <p className="text-[10px] font-medium text-[#6B7280]">24h Volume</p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#111111]">
                      {assetDetails.volume24hUsd !== null
                        ? new Intl.NumberFormat("en-US", {
                            style: "currency",
                            currency: "USD",
                            notation: "compact",
                            maximumFractionDigits: 2,
                          }).format(assetDetails.volume24hUsd)
                        : "—"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#FAF9F2] px-3.5 py-2.5">
                    <p className="text-[10px] font-medium text-[#6B7280]">24h Low / High</p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#111111]">
                      {assetDetails.low24hUsd !== null && assetDetails.high24hUsd !== null
                        ? `$${assetDetails.low24hUsd < 2 ? assetDetails.low24hUsd.toFixed(3) : assetDetails.low24hUsd.toFixed(2)} – $${assetDetails.high24hUsd < 2 ? assetDetails.high24hUsd.toFixed(3) : assetDetails.high24hUsd.toFixed(2)}`
                        : "—"}
                    </p>
                  </div>
                </div>

                {assetDetails.description && (
                  <div className="rounded-2xl bg-[#FAF9F2] px-3.5 py-3">
                    <p className="text-[10px] font-medium text-[#6B7280]">
                      About {selectedAsset.symbol}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#111111]/85">
                      {assetDetails.description}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-black/6 pt-3">
              <button
                type="button"
                onClick={() => setShowTechMeta((v) => !v)}
                className="flex w-full items-center justify-between text-xs text-[#6B7280]"
              >
                <span>Asset details</span>
                {showTechMeta ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showTechMeta && (
                <div className="mt-2.5 space-y-1.5 text-[11px] text-[#6B7280]">
                  <div className="flex items-center justify-between gap-2">
                    <span>Network &amp; standard</span>
                    <span className="text-[#111111]">
                      {CHAIN_DISPLAY_NAME[selectedAsset.chain] ?? selectedAsset.chain} ·{" "}
                      {selectedAsset.tokenStandard.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>Identifier</span>
                    <span className="truncate max-w-[175px] font-mono text-[#111111]">
                      {selectedAsset.addressOrMint}
                    </span>
                  </div>
                  <p className="pt-1 text-[10px] text-[#6B7280]">
                    Market prices are indicative only; PromptPay totals lock on Review.{" "}
                    <a
                      href="https://www.coingecko.com/en/api"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 underline text-[#111111]"
                    >
                      Powered by CoinGecko API
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const totalPortfolioUsd = valuation?.totalPortfolioUsd ?? spendableUsdc;

  const renderAssetRow = (asset: ValuatedAsset) => {
    const chainLabel = CHAIN_DISPLAY_NAME[asset.chain] ?? asset.chain;
    const isNearZero = asset.change24hPct !== null && Math.abs(asset.change24hPct) < 0.01;
    const deltaLabel =
      asset.change24hPct === null
        ? null
        : isNearZero
          ? "0.00%"
          : `${asset.change24hPct > 0 ? "+" : ""}${asset.change24hPct.toFixed(2)}%`;

    return (
      <button
        key={`${asset.chain}:${asset.addressOrMint}`}
        type="button"
        onClick={() => setSelectedAsset(asset)}
        className="flex w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:bg-[#FAF9F2]/55 active:opacity-80"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <TokenAvatar logoUrl={asset.logoUrl} symbol={asset.symbol} chain={asset.chain} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[14px] font-medium text-[#111111]">{asset.name}</p>
              <span className="shrink-0 rounded-full bg-[#FAF9F2] px-2 py-0.5 text-[10px] font-medium text-[#6B7280] ring-1 ring-black/[0.04]">
                {chainLabel}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] tabular-nums text-[#6B7280]">
              {asset.balanceUi.toLocaleString("en-US", {
                minimumFractionDigits: asset.balanceUi < 1 && asset.balanceUi > 0 ? 4 : 2,
                maximumFractionDigits: asset.balanceUi < 1 && asset.balanceUi > 0 ? 4 : 2,
              })}{" "}
              {asset.symbol}
              {asset.usdPrice !== null
                ? ` · $${asset.usdPrice < 0.01 ? asset.usdPrice.toFixed(5) : formatUsd(asset.usdPrice)}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 text-right">
          <div>
            <p className="text-[14px] font-semibold tabular-nums text-[#111111]">
              {asset.balanceUi > 0 && asset.usdValue !== null
                ? `$${formatUsd(asset.usdValue)}`
                : asset.usdPrice !== null
                  ? `$${asset.usdPrice < 0.01 ? asset.usdPrice.toFixed(5) : formatUsd(asset.usdPrice)}`
                  : "—"}
            </p>
            {deltaLabel !== null ? (
              <span
                className={`mt-0.5 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                  isNearZero
                    ? "text-[#6B7280]"
                    : (asset.change24hPct ?? 0) > 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-rose-50 text-rose-700"
                }`}
              >
                {deltaLabel}
              </span>
            ) : (
              <p className="text-[10px] text-[#6B7280]">
                {loading && !valuation
                  ? "Loading…"
                  : asset.priceStatus === "unavailable"
                    ? "Unavailable"
                    : "24h N/A"}
              </p>
            )}
          </div>
          <ChevronRight className="h-4 w-4 text-[#9CA3AF]" />
        </div>
      </button>
    );
  };

  return (
    <div className={`flex flex-1 flex-col justify-between bg-[#FAF9F2] px-5 pt-4 ${isTab ? "overflow-y-auto pb-24" : "pb-6"}`}>
      <div className="space-y-4">
        {isTab ? (
          <div className="flex items-start justify-between gap-3 pt-1">
            <div>
              <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#111111]">
                Assets
              </h1>
              <p className="mt-0.5 text-[13px] font-normal text-[#6B7280]">
                Holdings &amp; live CoinGecko values
              </p>
            </div>
            <button
              type="button"
              aria-label="Refresh prices"
              onClick={fetchValuation}
              className="mt-1 flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] active:scale-[0.96]"
            >
              <RefreshCw className={`h-4 w-4 stroke-[1.75] ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Back"
              onClick={onBack}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] active:scale-[0.96]"
            >
              <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
            </button>
            <span className="text-sm font-semibold text-[#111111]">Assets</span>
            <button
              type="button"
              aria-label="Refresh prices"
              onClick={fetchValuation}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] active:scale-[0.96]"
            >
              <RefreshCw className={`h-4 w-4 stroke-[1.75] ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        )}

        <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-[11px] font-normal text-[#6B7280]">Spendable balance</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-[#111111]">
                ${formatUsd(spendableUsdc)}
              </p>
              <p className="text-[11px] text-emerald-700">Instant PromptPay</p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-normal text-[#6B7280]">Portfolio value</p>
              {loading && !valuation ? (
                <div className="ml-auto mt-1.5 h-7 w-24 rounded-lg bg-[#FAF9F2] animate-pulse" />
              ) : (
                <p className="mt-1 text-2xl font-semibold tabular-nums text-[#111111]">
                  ${formatUsd(totalPortfolioUsd)}
                </p>
              )}
              <p className="text-[11px] tabular-nums text-[#6B7280]">
                {valuation?.totalPortfolioThb !== null && valuation?.totalPortfolioThb !== undefined
                  ? `≈ ฿${formatThb(valuation.totalPortfolioThb)} THB`
                  : "On-chain balances"}
              </p>
            </div>
          </div>

          {allocationSlices && (
            <div className="space-y-2 pt-0.5">
              <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[#FAF9F2] p-0.5">
                {allocationSlices.spendablePct > 0 && (
                  <div
                    style={{ width: `${allocationSlices.spendablePct}%` }}
                    className="rounded-full bg-[#FFDD00]"
                    title={`Spendable ${allocationSlices.spendablePct}%`}
                  />
                )}
                {allocationSlices.solPct > 0 && (
                  <div
                    style={{ width: `${allocationSlices.solPct}%` }}
                    className="rounded-full bg-[#111111]"
                    title={`SOL ${allocationSlices.solPct}%`}
                  />
                )}
                {allocationSlices.otherPct > 0 && (
                  <div
                    style={{ width: `${allocationSlices.otherPct}%` }}
                    className="rounded-full bg-[#D1D5DB]"
                    title={`Other ${allocationSlices.otherPct}%`}
                  />
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#6B7280] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#FFDD00]" />
                  Stablecoins {allocationSlices.spendablePct}%
                </span>
                {allocationSlices.solPct > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#111111]" />
                    SOL {allocationSlices.solPct}%
                  </span>
                )}
                {allocationSlices.otherPct > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#D1D5DB]" />
                    Other {allocationSlices.otherPct}%
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-black/6 pt-2.5 text-[11px] text-[#6B7280]">
            <span>
              {loading && !valuation
                ? isTh
                  ? "กำลังโหลดราคาล่าสุด…"
                  : "Loading live prices…"
                : valuation?.freshness === "fresh"
                  ? isTh
                    ? "ราคาปัจจุบัน · แตะเพื่อดูกราฟ"
                    : "Live · Tap any asset for chart"
                  : valuation?.freshness === "stale"
                    ? isTh
                      ? "ข้อมูลแคช · แตะเพื่อดูกราฟ"
                      : "Cached · Tap any asset for chart"
                    : isTh
                      ? "ไม่สามารถเชื่อมต่อข้อมูลราคาได้"
                      : "Indicative market feed unavailable"}
            </span>
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-[#111111]"
            >
              {isTh ? "ขับเคลื่อนโดย CoinGecko API" : "Powered by CoinGecko API"}
            </a>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: "all", label: isTh ? "ทุกเครือข่าย" : "All networks" },
              { id: "solana", label: "Solana" },
              { id: "base", label: "Base" },
              { id: "bsc", label: "BNB Chain" },
            ] as const
          ).map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setNetworkFilter(n.id)}
              className={`min-h-[34px] shrink-0 rounded-full px-3.5 py-1.5 text-[11px] font-medium transition-colors ${
                networkFilter === n.id
                  ? "bg-[#111111] text-white"
                  : "bg-white text-[#6B7280] shadow-[0_2px_8px_rgba(0,0,0,0.03)]"
              }`}
            >
              {n.label}
            </button>
          ))}
        </div>

        {valuationInputs.length > 2 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={assetSearch}
              onChange={(e) => setAssetSearch(e.target.value)}
              placeholder={isTh ? "ค้นหาเหรียญหรือเครือข่าย…" : "Search token or network…"}
              className="w-full rounded-full bg-white py-2.5 pr-3 pl-9 text-base text-[#111111] shadow-[0_2px_10px_rgba(0,0,0,0.03)] border border-transparent outline-none placeholder:text-[#9CA3AF] sm:text-xs"
            />
          </div>
        )}

        <div className="rounded-[28px] bg-white px-4 py-2 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent divide-y divide-black/6">
          {displayedAssets.map(renderAssetRow)}
        </div>

        {totalPortfolioUsd <= 0 && (
          <div className="rounded-[24px] bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.035)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#111111]">Ready to fund your wallet?</p>
              <p className="text-[11px] text-[#6B7280]">
                Deposit USDC on Solana or Base to start paying PromptPay QRs.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAddFunds}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FFDD00] px-3.5 py-2 text-xs font-semibold text-[#111111] active:scale-[0.96]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add funds
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
