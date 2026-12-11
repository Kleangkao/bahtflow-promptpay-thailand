"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Delete,
  Home,
  ImagePlus,
  Layers,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  User,
  X,
} from "lucide-react";
import { AnimatedPaidCheck, FX_THB_PER_USD, MobileAppShell } from "./shared";
import {
  BAHTFLOW_LOCALE_KEY,
  formatShortTime,
  getInitialLocale,
  UI_COPY,
  type Locale,
} from "@/lib/i18n";
import {
  DFLOW_TOKENS,
  executeSafeDFlowConversion,
  fetchMainnetBalances,
  requestDFlowQuote,
  requestShortfallDFlowQuote,
  type DFlowQuote,
  type MainnetWalletBalances,
} from "@/lib/dflow/swap-engine";
import { fetchDevnetBalances } from "@/lib/devnet-wallet";
import { parseThaiPromptPayQr, type ParsedPromptPayQr } from "@/lib/promptpay";
import { resolveRecipientIdentity, type RecipientIdentity } from "@/lib/recipient-identity";
import type { SessionActivityState } from "@/lib/activity-store";
import {
  CdpEmbeddedWalletAdapter,
  ExternalSolanaWalletAdapter,
} from "@/lib/wallet/solana-adapters";
import type { WalletAdapter } from "@/lib/wallet/types";
import { CdpEmailTrigger, useBahtFlowCdp } from "@/components/wallet/CdpWalletProvider";
import { WalletBrandIcon } from "@/components/wallet/WalletBrandIcon";
import { AssetsPortfolioSection } from "@/components/wallet/AssetsPortfolioSection";
import { CardTopUpSection } from "@/components/wallet/CardTopUpSection";
import {
  buildSmartFundingPlan,
  deriveRouteExecutionSummary,
  type NormalizedPaymentRoute,
} from "@/lib/payments/funding-planner";
import {
  DEMO_ACTIVITY,
  DEMO_CONNECTED_WALLETS,
  DEMO_EVM_BALANCES,
  DEMO_MAINNET_BALANCES,
  DEMO_SAMPLE_QR,
  DEMO_WALLET_EVM,
  DEMO_WALLET_SOL_PRIMARY,
} from "@/lib/dev-preview-fixture";
import type {
  AssetValuationInput,
  PortfolioValuationResponse,
  ValuatedAsset,
} from "@/lib/market-data/coingecko";
import {
  discoverSolanaWallets,
  registerSolanaMobileWallets,
  subscribeWalletStandardChanges,
  WalletStandardAdapter,
  type DiscoveredWalletEntry,
} from "@/lib/wallet/wallet-standard";

type D2Tab = "home" | "assets" | "activity" | "account";
type D2PaymentMode = "production" | "testnet" | "demo";

const D2_WALLETS_KEY = "bahtflow_d2_wallets_v1";
const D2_ACTIVE_WALLET_KEY = "bahtflow_d2_active_idx_v1";
const D2_MODE_KEY = "bahtflow_d2_mode_v1";
const D2_AUTO_CONVERT_KEY = "bahtflow_d2_autoconvert_v1";
const D2_PENDING_ORDER_KEY = "bahtflow_pending_devnet_order_v1";

interface PendingOrderRecovery {
  orderId: string;
  serverOrderId?: string;
  orderToken: string;
  amountThb: number;
  recipientName: string;
  environment: "production" | "testnet";
  walletAddress?: string;
  txHash?: string;
  createdAt: string;
}

interface ConnectedWalletEntry {
  id: string;
  label: string;
  address: string;
  provider: string;
  iconUrl?: string;
}

type D2Flow =
  | { name: "tabs" }
  | { name: "scan" }
  | { name: "amount"; identity: RecipientIdentity; emoji: string; rawQr: string; parsed: ParsedPromptPayQr }
  | {
      name: "review";
      identity: RecipientIdentity;
      emoji: string;
      rawQr: string;
      parsed: ParsedPromptPayQr;
      amountThb: number;
    }
  | {
      name: "processing";
      displayLabel: string;
      amountThb: number;
      totalUsd: number;
    }
  | {
      name: "receipt";
      merchant: string;
      identifier: string;
      amountThb: number;
      totalUsd: number;
      providerFeeUsd: number;
      networkFeeLabel: string;
      ref: string;
      time: string;
      isTag29?: boolean;
      isSimulated: boolean;
      onChainTxSig?: string;
      gasMethodLabel?: string;
      kind?: "pay" | "topup" | "deposit" | "convert";
      rawQr?: string;
      parsed?: ParsedPromptPayQr;
      identity?: RecipientIdentity;
      emoji?: string;
      fromTab?: "home" | "activity";
    }
  | { name: "add-funds" }
  | { name: "convert" }
  | { name: "assets"; assetSymbol?: string };

function formatProviderLabel(provider?: string | null): string {
  if (!provider) return "Solana Wallet";
  if (provider.includes("coinbase")) return "Coinbase Wallet";
  if (provider.includes("phantom")) return "Phantom";
  if (provider.includes("solflare")) return "Solflare";
  if (provider.includes("external")) return "External Wallet";
  return "Solana Wallet";
}

function resolveExternalProviderKind(provider?: string | null): "phantom" | "solflare" | null {
  if (!provider) return null;
  if (provider === "phantom") return "phantom";
  if (provider === "solflare") return "solflare";
  if (provider.includes("external")) {
    if (typeof window !== "undefined") {
      const w = window as unknown as {
        phantom?: { solana?: unknown };
        solflare?: unknown;
        solana?: { isPhantom?: boolean; isSolflare?: boolean };
      };
      if (w.phantom?.solana || w.solana?.isPhantom) return "phantom";
      if (w.solflare || w.solana?.isSolflare) return "solflare";
    }
    return "phantom";
  }
  return null;
}

function buildCutoutCardPath(w: number, h: number, R = 26, nw = 144, nh = 48, r = 18): string {
  const safeW = Math.max(w, nw + R + r + 20);
  const safeH = Math.max(h, nh + R + r + 20);
  return [
    `M ${R} 0`,
    `L ${safeW - R} 0`,
    `A ${R} ${R} 0 0 1 ${safeW} ${R}`,
    `L ${safeW} ${safeH - nh - r}`,
    `A ${r} ${r} 0 0 1 ${safeW - r} ${safeH - nh}`,
    `L ${safeW - nw + r} ${safeH - nh}`,
    `A ${r} ${r} 0 0 0 ${safeW - nw} ${safeH - nh + r}`,
    `L ${safeW - nw} ${safeH - r}`,
    `A ${r} ${r} 0 0 1 ${safeW - nw - r} ${safeH}`,
    `L ${R} ${safeH}`,
    `A ${R} ${R} 0 0 1 0 ${safeH - R}`,
    `L 0 ${R}`,
    `A ${R} ${R} 0 0 1 ${R} 0`,
    "Z",
  ].join(" ");
}

function WalletHeroCard({
  activeWallet,
  inactiveWallet,
  activeCardTheme,
  spendableUsdc,
  otherTokensUsd,
  fxRate,
  fxLoading = false,
  fxStale = false,
  isSwitching,
  onSwitchWallet,
  onAddWallet,
  onOpenAssets,
  locale = "en",
}: {
  activeWallet: ConnectedWalletEntry | null;
  inactiveWallet: ConnectedWalletEntry | null;
  activeCardTheme: "dark" | "yellow";
  spendableUsdc: number;
  otherTokensUsd: number;
  fxRate: number | null;
  fxLoading?: boolean;
  fxStale?: boolean;
  isSwitching: boolean;
  onSwitchWallet: () => void;
  onAddWallet: () => void;
  onOpenAssets: () => void;
  locale?: Locale;
}) {
  const ht = UI_COPY[locale];
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 350, h: 162 });

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isDark = activeCardTheme === "dark";
  const cardFill = isDark ? "#141414" : "#FFDD00";
  const backFill = isDark ? "#FFDD00" : "#141414";
  const backText = isDark ? "text-[#111111]" : "text-white";
  const path = useMemo(() => buildCutoutCardPath(size.w, size.h), [size.w, size.h]);

  return (
    <div className="relative">
      {/* Stacked back card: rendered ONLY when 2+ real connected wallets exist */}
      {inactiveWallet && (
        <button
          type="button"
          onClick={onSwitchWallet}
          aria-label={`Switch to ${inactiveWallet.label}`}
          style={{ backgroundColor: backFill }}
          className={`flex h-11 w-full items-start justify-between rounded-t-[26px] px-5 pt-2.5 text-[11px] font-medium ${backText} transition-transform duration-300 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] motion-reduce:transition-none`}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <WalletBrandIcon
              provider={inactiveWallet.provider}
              label={inactiveWallet.label}
              iconUrl={inactiveWallet.iconUrl}
              size="xs"
            />
            <span className="truncate">
              {inactiveWallet.provider === "coinbase-cdp" ? "Coinbase Email" : inactiveWallet.label}
            </span>
          </span>
          <span className="font-mono tracking-wider opacity-80">
            •••• {inactiveWallet.address.slice(-4)}
          </span>
        </button>
      )}

      {/* Front active card with genuine concave bottom-right cutout */}
      <div
        ref={cardRef}
        role="button"
        tabIndex={0}
        aria-label="View your portfolio and assets"
        onClick={onOpenAssets}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenAssets();
          }
        }}
        className={`relative cursor-pointer ${inactiveWallet ? "-mt-3.5" : ""} min-h-[162px] transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.99] motion-reduce:transition-none ${
          isSwitching ? "scale-[0.985] opacity-90" : "scale-100 opacity-100"
        }`}
      >
        <svg
          viewBox={`0 0 ${size.w} ${size.h}`}
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          style={{ filter: "drop-shadow(0 16px 30px rgba(0, 0, 0, 0.13))" }}
          aria-hidden="true"
        >
          <path d={path} fill={cardFill} />
        </svg>

        <div
          className={`relative z-10 flex min-h-[162px] flex-col justify-between p-5 ${
            isDark ? "text-white" : "text-[#111111]"
          }`}
        >
          {/* Card top row: active wallet & live FX */}
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className={`inline-flex min-w-0 items-center gap-1.5 font-normal ${isDark ? "text-white/75" : "text-[#111111]/85"}`}>
              {activeWallet ? (
                <WalletBrandIcon
                  provider={activeWallet.provider}
                  label={activeWallet.label}
                  iconUrl={activeWallet.iconUrl}
                  size="xs"
                />
              ) : (
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    isDark ? "bg-white/35" : "bg-[#111111]/35"
                  }`}
                />
              )}
              <span className="truncate">
                {activeWallet
                  ? `${activeWallet.provider === "coinbase-cdp" ? "Coinbase Email" : activeWallet.label} · •••• ${activeWallet.address.slice(-4)}`
                  : ht.noWalletConnected}
              </span>
            </span>
            <span className={`shrink-0 whitespace-nowrap tabular-nums ${isDark ? "text-white/55" : "text-[#111111]/65"}`}>
              {fxRate !== null
                ? `1 USDC ≈ ฿${fxRate.toFixed(2)}${fxStale ? " · Stale" : ""}`
                : fxLoading
                  ? "Loading rate…"
                  : "Rate unavailable"}
            </span>
          </div>

          {/* Primary Spendable Balance */}
          <div className="my-1.5">
            <p className={`text-xs font-normal ${isDark ? "text-white/60" : "text-[#111111]/65"}`}>
              {ht.spendableBalance}
            </p>
            <p className="mt-0.5 text-[33px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums">
              ${spendableUsdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className={`mt-1 text-xs font-normal tabular-nums ${isDark ? "text-white/60" : "text-[#111111]/65"}`}>
              {fxRate !== null
                ? `≈ ฿${(spendableUsdc * fxRate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} THB`
                : fxLoading
                  ? "Fetching THB estimate…"
                  : "THB estimate unavailable"}
            </p>
          </div>

          {/* Bottom-left subtle distinction for non-spendable / auto-convert assets */}
          <div className="pr-[144px]">
            {otherTokensUsd > 0.01 ? (
              <div className="flex flex-col items-start gap-0.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAssets();
                  }}
                  className={`inline-flex items-center gap-1 text-[11px] font-normal transition-opacity hover:opacity-100 ${
                    isDark ? "text-white/70" : "text-[#111111]/75"
                  }`}
                >
                  <span>{locale === "th" ? "สินทรัพย์อื่น" : "Other assets"}</span>
                  <span className={`font-medium tabular-nums ${isDark ? "text-[#FFDD00]" : "text-[#111111]"}`}>
                    ~${otherTokensUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </button>
                <a
                  href="https://www.coingecko.com/en/api"
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className={`text-[10px] underline underline-offset-2 transition-opacity hover:opacity-100 ${
                    isDark ? "text-white/55" : "text-[#111111]/60"
                  }`}
                >
                  Powered by CoinGecko API
                </a>
              </div>
            ) : (
              <span className={`text-[11px] ${isDark ? "text-white/45" : "text-[#111111]/60"}`}>
                {activeWallet
                  ? locale === "th"
                    ? "แตะการ์ดเพื่อดูสินทรัพย์"
                    : "Tap card for My Assets"
                  : ht.connectWalletToPay}
              </span>
            )}
          </div>
        </div>

        {/* + Add wallet pill nestled inside the concave cutout */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddWallet();
          }}
          className="absolute right-0 bottom-0 z-20 inline-flex h-[40px] w-[134px] items-center justify-center gap-2 rounded-full bg-[#111111] px-3 text-xs font-medium text-white shadow-[0_8px_18px_rgba(0,0,0,0.16)] transition-transform duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] [-webkit-tap-highlight-color:transparent]"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#111111]">
            <Plus className="h-3.5 w-3.5 stroke-[2]" />
          </span>
          <span>{ht.addWallet}</span>
        </button>
      </div>
    </div>
  );
}

export function ConceptD2({
  defaultMode = "live",
}: {
  defaultMode?: "live" | "demo";
} = {}) {
  const [appMode, setAppMode] = useState<"live" | "demo">(defaultMode);
  const [locale, setLocale] = useState<Locale>("en");
  const t = UI_COPY[locale];
  const [portfolioSheetOpen, setPortfolioSheetOpen] = useState(false);
  const [selectedAssetSymbol, setSelectedAssetSymbol] = useState<string | null>(null);
  const [demoExtraActivity, setDemoExtraActivity] = useState<SessionActivityState["records"]>([]);
  const [demoUsdcSpent, setDemoUsdcSpent] = useState(0);
  const isPreviewActive = appMode === "demo";
  const isDevPopulated = appMode === "demo";

  useEffect(() => {
    const initialLoc = getInitialLocale();
    setLocale(initialLoc);
    if (typeof document !== "undefined") {
      document.documentElement.lang = initialLoc;
    }
  }, []);

  const updateLocale = useCallback((next: Locale) => {
    setLocale(next);
    try {
      window.localStorage.setItem(BAHTFLOW_LOCALE_KEY, next);
      if (typeof document !== "undefined") {
        document.documentElement.lang = next;
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const qs = new URLSearchParams(window.location.search);
    const m = qs.get("mode");
    if (m === "live" || m === "demo") {
      setAppMode(m);
    }
    const t = qs.get("tab");
    if (t === "home" || t === "assets" || t === "activity" || t === "account") {
      setTab(t);
    }
  }, []);

  const cdp = useBahtFlowCdp();
  const [tab, setTab] = useState<D2Tab>("home");
  const [flow, setFlow] = useState<D2Flow>({ name: "tabs" });
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [receiptDetailsExpanded, setReceiptDetailsExpanded] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [numStr, setNumStr] = useState("100");
  const [pasteQr, setPasteQr] = useState("");
  const [qrError, setQrError] = useState<string | null>(null);
  const [receiveQrDataUrl, setReceiveQrDataUrl] = useState<string | null>(null);
  const [receiveNetwork, setReceiveNetwork] = useState<"solana" | "base" | "bsc">("solana");
  const [activityCategory, setActivityCategory] = useState<"all" | "pay" | "convert" | "topup">("all");
  const [homeLiveOtherTokensUsd, setHomeLiveOtherTokensUsd] = useState<number | null>(null);
  const [heldPortfolioValuation, setHeldPortfolioValuation] = useState<PortfolioValuationResponse | null>(null);
  const [heldPortfolioAssets, setHeldPortfolioAssets] = useState<ValuatedAsset[]>([]);
  const [heldPortfolioTotalUsd, setHeldPortfolioTotalUsd] = useState<number | null>(null);
  const [heldPortfolioTotalThb, setHeldPortfolioTotalThb] = useState<number | null>(null);

  // Real connected wallets (never fabricated)
  const [connectedWallets, setConnectedWallets] = useState<ConnectedWalletEntry[]>([]);
  const [activeWalletIdx, setActiveWalletIdx] = useState(0);
  const [isSwitchingCard, setIsSwitchingCard] = useState(false);
  const [addWalletOpen, setAddWalletOpen] = useState(false);
  const [discoveredWallets, setDiscoveredWallets] = useState<DiscoveredWalletEntry[]>([]);
  const [walletConnectError, setWalletConnectError] = useState<string | null>(null);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);

  const [mainnetBalances, setMainnetBalances] = useState<MainnetWalletBalances | null>(null);
  const [cdpEvmBalances, setCdpEvmBalances] = useState<
    Array<{
      chain: "base" | "bsc";
      addressOrMint: string;
      symbol: string;
      name: string;
      decimals: number;
      balanceUi: number;
      spendableForPromptPay?: boolean;
    }>
  >([]);
  const [copiedEvmAddr, setCopiedEvmAddr] = useState(false);
  const [devnetUsdcBalance, setDevnetUsdcBalance] = useState<number>(0);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [activityState, setActivityState] = useState<SessionActivityState | null>(null);
  const [productionEnabled, setProductionEnabled] = useState(false);
  const [maxPilotThb, setMaxPilotThb] = useState<number | null>(null);
  const [dynamicMinThb, setDynamicMinThb] = useState<number>(56);
  const [liveFxRate, setLiveFxRate] = useState<number | null>(null);
  const [fxLoading, setFxLoading] = useState(true);
  const [fxStale, setFxStale] = useState(false);
  const [paymentMode, setPaymentMode] = useState<D2PaymentMode>("production");
  const [autoConvertEnabled, setAutoConvertEnabled] = useState(true);
  const [verifiedWallets, setVerifiedWallets] = useState<Record<string, boolean>>({});
  const [serverVerifiedAddress, setServerVerifiedAddress] = useState<string | null>(null);
  const [pendingRecoveryOrder, setPendingRecoveryOrder] = useState<PendingOrderRecovery | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [resumingPending, setResumingPending] = useState(false);
  const [resumingPay, setResumingPay] = useState(false);
  const [sessionHydrated, setSessionHydrated] = useState(false);
  const [onboardingStatus, setOnboardingStatus] = useState<{
    kycStatus: string;
    thMarketStatus: string;
    email: string | null;
    gaianUserReady: boolean;
  }>({ kycStatus: "unknown", thMarketStatus: "unknown", email: null, gaianUserReady: false });

  const adaptersRef = useRef<Map<string, WalletAdapter>>(new Map());
  const submittingRef = useRef(false);
  const balanceSeqRef = useRef(0);
  const quoteSeqRef = useRef(0);
  const walletAddressRef = useRef<string | null>(null);

  // Live Review & Confirm quote + DFlow shortfall quote
  const [liveQuote, setLiveQuote] = useState<{
    quoteId: string;
    quoteToken: string;
    settlementAmount: number;
    settlementCurrency?: "USDC" | "USDT";
    baseUsd: number;
    feeUsd: number;
    fxRate: number | null;
  fxLoading?: boolean;
  fxStale?: boolean;
    beneficiaryName: string | null;
    expiresAtMs: number;
    isLive: boolean;
  } | null>(null);
  const [selectedFundingRouteId, setSelectedFundingRouteId] = useState<string | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteNowMs, setQuoteNowMs] = useState<number>(() => Date.now());
  const [shortfallQuote, setShortfallQuote] = useState<DFlowQuote | null>(null);
  const [shortfallLoading, setShortfallLoading] = useState(false);
  const [processingStatusText, setProcessingStatusText] = useState("Preparing payment...");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmNotice, setConfirmNotice] = useState<string | null>(null);

  // Manual Convert state
  const [convertSolAmount, setConvertSolAmount] = useState<number>(0.02);
  const [manualConvertQuote, setManualConvertQuote] = useState<DFlowQuote | null>(null);
  const [manualConvertLoading, setManualConvertLoading] = useState(false);
  const [manualConvertSubmitting, setManualConvertSubmitting] = useState(false);
  const [manualConvertError, setManualConvertError] = useState<string | null>(null);
  const [manualConvertNotice, setManualConvertNotice] = useState<string | null>(null);

  // Scan QR file upload + camera state
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [onboardingEmailInput, setOnboardingEmailInput] = useState("");
  const [onboardingNotice, setOnboardingNotice] = useState<string | null>(null);
  const [onboardingKycUrl, setOnboardingKycUrl] = useState<string | null>(null);
  const [signingOutCdp, setSigningOutCdp] = useState(false);
  const [verifyingWallet, setVerifyingWallet] = useState(false);
  const [walletVerifyNotice, setWalletVerifyNotice] = useState<string | null>(null);

  const registerWallet = useCallback((entry: ConnectedWalletEntry, makeActive = false) => {
    setConnectedWallets((prev) => {
      const existingIdx = prev.findIndex((w) => w.address === entry.address);
      if (existingIdx >= 0) {
        if (makeActive) setActiveWalletIdx(existingIdx);
        return prev;
      }
      const next = [...prev, entry];
      if (makeActive) setActiveWalletIdx(next.length - 1);
      return next;
    });
  }, []);

  const savePendingRecovery = useCallback((p: PendingOrderRecovery | null) => {
    setPendingRecoveryOrder(p);
    try {
      if (p) window.localStorage.setItem(D2_PENDING_ORDER_KEY, JSON.stringify(p));
      else window.localStorage.removeItem(D2_PENDING_ORDER_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  // Restore persisted D2 session preferences & wallets on mount
  useEffect(() => {
    try {
      const savedWallets = window.localStorage.getItem(D2_WALLETS_KEY);
      if (savedWallets) {
        const parsed = JSON.parse(savedWallets) as ConnectedWalletEntry[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setConnectedWallets(parsed);
        }
      }
      const savedIdx = window.localStorage.getItem(D2_ACTIVE_WALLET_KEY);
      if (savedIdx !== null) {
        const idxNum = Number.parseInt(savedIdx, 10);
        if (Number.isFinite(idxNum) && idxNum >= 0) setActiveWalletIdx(idxNum);
      }
      const savedMode = window.localStorage.getItem(D2_MODE_KEY);
      if (savedMode === "production" || savedMode === "testnet" || savedMode === "demo") {
        setPaymentMode(savedMode);
      }
      const savedAuto = window.localStorage.getItem(D2_AUTO_CONVERT_KEY);
      if (savedAuto !== null) setAutoConvertEnabled(savedAuto === "true");
      const savedPending = window.localStorage.getItem(D2_PENDING_ORDER_KEY);
      if (savedPending) {
        const p = JSON.parse(savedPending) as PendingOrderRecovery;
        if (p?.orderId) setPendingRecoveryOrder(p);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Persist wallets, active index, paymentMode, autoConvertEnabled
  useEffect(() => {
    try {
      if (connectedWallets.length > 0) {
        window.localStorage.setItem(D2_WALLETS_KEY, JSON.stringify(connectedWallets));
      }
      window.localStorage.setItem(D2_ACTIVE_WALLET_KEY, String(activeWalletIdx));
      window.localStorage.setItem(D2_MODE_KEY, paymentMode);
      window.localStorage.setItem(D2_AUTO_CONVERT_KEY, String(autoConvertEnabled));
    } catch {
      // ignore
    }
  }, [connectedWallets, activeWalletIdx, paymentMode, autoConvertEnabled]);

  const refreshIdentityStatus = useCallback(async () => {
    try {
      const r = await fetch("/api/gaian/onboarding");
      const d = (await r.json()) as {
        kycStatus?: string;
        thMarketStatus?: string;
        email?: string | null;
        gaianUserId?: string | null;
      };
      setOnboardingStatus((prev) => ({
        kycStatus: d.kycStatus ?? prev.kycStatus,
        thMarketStatus: d.thMarketStatus ?? prev.thMarketStatus,
        email: d.email ?? prev.email,
        gaianUserReady: Boolean(d.gaianUserId),
      }));
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    fetch("/api/activity")
      .then((r) => r.json())
      .then((s: SessionActivityState) => {
        if (Array.isArray(s.records)) setActivityState(s);
      })
      .catch(() => {});

    fetch("/api/orders?env=production")
      .then((r) => r.json())
      .then(
        (d: {
          user?: { walletAddress?: string | null; authProvider?: string | null; email?: string | null };
          pendingRecovery?: Array<{
            orderId: string;
            providerOrderId?: string | null;
            onChainTxSig?: string | null;
            amountThb: number;
            recipientName: string;
            createdAt: number;
          }>;
        }) => {
          if (d.user?.walletAddress) {
            const addr = d.user.walletAddress;
            const isVerifiedProvider =
              d.user.authProvider === "coinbase-cdp-verified" ||
              d.user.authProvider === "external-ed25519-verified";
            if (isVerifiedProvider) {
              setServerVerifiedAddress(addr);
              setVerifiedWallets((prev) => ({ ...prev, [addr]: true }));
            }
            registerWallet({
              id: `session-${addr}`,
              label: formatProviderLabel(d.user.authProvider),
              address: addr,
              provider: d.user.authProvider ?? "external",
            });
          }
          if (d.user?.email) {
            setOnboardingStatus((prev) => ({ ...prev, email: d.user?.email ?? null }));
          }
          const first = d.pendingRecovery?.[0];
          if (first) {
            setPendingRecoveryOrder((prev) =>
              prev ?? {
                orderId: first.providerOrderId || first.orderId,
                serverOrderId: first.orderId,
                orderToken: "",
                txHash: first.onChainTxSig ?? undefined,
                amountThb: first.amountThb,
                recipientName: first.recipientName,
                environment: "production",
                walletAddress: d.user?.walletAddress ?? undefined,
                createdAt: new Date(first.createdAt).toISOString(),
              }
            );
          } else {
            setPendingRecoveryOrder(null);
          }
        }
      )
      .catch(() => {})
      .finally(() => setSessionHydrated(true));

    fetch("/api/gaian/production")
      .then((r) => r.json())
      .then(
        (d: {
          productionEnabled?: boolean;
          maxPilotThb?: number | null;
          minThb?: number;
          liveFxRate?: number | null;
          fxSource?: string;
        }) => {
          setProductionEnabled(Boolean(d.productionEnabled));
          setMaxPilotThb(
            typeof d.maxPilotThb === "number" && d.maxPilotThb > 0 ? d.maxPilotThb : null
          );
          if (typeof d.minThb === "number" && d.minThb > 0) {
            setDynamicMinThb(d.minThb);
          }
          if (typeof d.liveFxRate === "number" && d.liveFxRate > 10) {
            setLiveFxRate(d.liveFxRate);
            setFxStale(d.fxSource === "gaian-cached-stale");
          } else {
            setLiveFxRate(null);
            setFxStale(true);
          }
          setFxLoading(false);
        }
      )
      .catch(() => {
        setFxLoading(false);
      });

    refreshIdentityStatus();
  }, [registerWallet, refreshIdentityStatus]);

  // Register Solana Mobile (Seeker Connect + Android MWA) and subscribe to Wallet Standard discovery
  useEffect(() => {
    registerSolanaMobileWallets();
    const sync = () => setDiscoveredWallets(discoverSolanaWallets());
    sync();
    const unsub = subscribeWalletStandardChanges(sync);
    const timer = window.setTimeout(sync, 400);
    return () => {
      unsub();
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (addWalletOpen) {
      setDiscoveredWallets(discoverSolanaWallets());
    }
  }, [addWalletOpen]);

  // Bind Coinbase Embedded Wallet adapter when signed in — never overwrite an active external wallet in SQLite
  useEffect(() => {
    if (!cdp.isSignedIn || !cdp.cdpSolanaAddress) return;
    const addr = cdp.cdpSolanaAddress;
    const adapter = new CdpEmbeddedWalletAdapter({
      address: addr,
      signTransactionBase64: cdp.signSolanaTxBase64,
      disconnect: cdp.signOut,
    });
    adaptersRef.current.set(addr, adapter);
    registerWallet({
      id: `cdp-${addr}`,
      label: "Coinbase Wallet",
      address: addr,
      provider: "coinbase-cdp",
    });

    if (!sessionHydrated) return;
    // Only auto-link CDP to SQLite if no external wallet is currently verified/active
    const currentActive = connectedWallets[activeWalletIdx] ?? connectedWallets[0] ?? null;
    const hasExternalSessionOrActive =
      (serverVerifiedAddress && serverVerifiedAddress !== addr) ||
      (currentActive && currentActive.address !== addr && currentActive.provider !== "coinbase-cdp");
    if (hasExternalSessionOrActive) return;

    Promise.resolve(cdp.getAccessToken())
      .then((cdpAccessToken) =>
        fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "linkAccount",
            walletAddress: addr,
            authProvider: "coinbase-cdp",
            ...(cdpAccessToken ? { cdpAccessToken } : {}),
          }),
        })
      )
      .then((r) => {
        if (r.ok) {
          setServerVerifiedAddress(addr);
          setVerifiedWallets((prev) => ({ ...prev, [addr]: true }));
        }
      })
      .catch(() => {});
  }, [
    cdp.isSignedIn,
    cdp.cdpSolanaAddress,
    cdp.signSolanaTxBase64,
    cdp.signOut,
    cdp.getAccessToken,
    registerWallet,
    sessionHydrated,
    serverVerifiedAddress,
    connectedWallets,
    activeWalletIdx,
  ]);

  const effectiveConnectedWallets = isPreviewActive ? DEMO_CONNECTED_WALLETS : connectedWallets;
  const activeWallet =
    effectiveConnectedWallets[activeWalletIdx % Math.max(1, effectiveConnectedWallets.length)] ?? null;
  const inactiveWallet =
    effectiveConnectedWallets.length >= 2
      ? effectiveConnectedWallets[(activeWalletIdx + 1) % effectiveConnectedWallets.length]
      : null;
  const walletAddress = activeWallet?.address ?? null;
  const authProvider = activeWallet?.provider ?? null;

  const getActiveAdapter = useCallback(async (): Promise<WalletAdapter | null> => {
    if (!activeWallet) return null;
    const existing = adaptersRef.current.get(activeWallet.address);
    if (existing) return existing;
    if (activeWallet.provider === "coinbase-cdp" && cdp.isSignedIn && cdp.cdpSolanaAddress === activeWallet.address) {
      const adapter = new CdpEmbeddedWalletAdapter({
        address: cdp.cdpSolanaAddress,
        signTransactionBase64: cdp.signSolanaTxBase64,
        disconnect: cdp.signOut,
      });
      adaptersRef.current.set(activeWallet.address, adapter);
      return adapter;
    }
    const discovered = discoverSolanaWallets().find(
      (w) => w.slug === activeWallet.provider && Boolean(w.walletStandard)
    );
    if (discovered?.walletStandard) {
      const adapter = new WalletStandardAdapter(discovered);
      await adapter.connect();
      adaptersRef.current.set(activeWallet.address, adapter);
      return adapter;
    }
    const externalKind = resolveExternalProviderKind(activeWallet.provider);
    if (externalKind) {
      const adapter = new ExternalSolanaWalletAdapter(externalKind);
      await adapter.connect();
      adaptersRef.current.set(activeWallet.address, adapter);
      return adapter;
    }
    return null;
  }, [activeWallet, cdp.isSignedIn, cdp.cdpSolanaAddress, cdp.signSolanaTxBase64, cdp.signOut]);

  const refreshActiveBalances = useCallback(
    async (addr: string, mode: D2PaymentMode) => {
      const seq = ++balanceSeqRef.current;
      setBalanceLoading(true);
      try {
        if (mode === "testnet") {
          const devBal = await fetchDevnetBalances(addr);
          if (seq === balanceSeqRef.current) setDevnetUsdcBalance(devBal.usdc);
        } else if (mode === "production") {
          const mainBal = await fetchMainnetBalances(addr);
          if (seq === balanceSeqRef.current) setMainnetBalances(mainBal);
        }
      } catch {
        // ignore transient RPC failures
      } finally {
        if (seq === balanceSeqRef.current) setBalanceLoading(false);
      }
    },
    []
  );

  // Isolate balances, quotes, errors, and notices per active wallet & mode
  useEffect(() => {
    walletAddressRef.current = walletAddress;
    quoteSeqRef.current += 1;
    setMainnetBalances(null);
    setDevnetUsdcBalance(0);
    setLiveQuote(null);
    setShortfallQuote(null);
    setManualConvertQuote(null);
    setQuoteError(null);
    setConfirmError(null);
    setConfirmNotice(null);
    setManualConvertError(null);
    setManualConvertNotice(null);
    setRecoveryNotice(null);
    setWalletVerifyNotice(null);
    if (!walletAddress) return;
    refreshActiveBalances(walletAddress, paymentMode);
  }, [walletAddress, paymentMode, refreshActiveBalances]);

  // Fetch Base & BSC balances strictly for the signed-in Coinbase Embedded EVM account
  useEffect(() => {
    if (!cdp.isSignedIn || !cdp.cdpEvmAddress || activeWallet?.provider !== "coinbase-cdp") {
      setCdpEvmBalances([]);
      return;
    }
    let active = true;
    fetch("/api/multichain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "balances", evmAddress: cdp.cdpEvmAddress }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { balances?: Array<{ chain: string; settlementTokenAddress: string; settlementTokenSymbol: string; settlementTokenBalanceUi: number }> } | null) => {
        if (!active || !d?.balances) return;
        const mapped = d.balances
          .filter((b) => (b.chain === "base" || b.chain === "bsc") && b.settlementTokenBalanceUi > 0)
          .map((b) => ({
            chain: b.chain as "base" | "bsc",
            addressOrMint: b.settlementTokenAddress,
            symbol: b.settlementTokenSymbol,
            name: b.chain === "base" ? "USD Coin (Base)" : "Tether USD (BNB Chain)",
            decimals: b.chain === "base" ? 6 : 18,
            balanceUi: b.settlementTokenBalanceUi,
            spendableForPromptPay: false, // Gated until EVM_DIRECT_PAYMENTS_ENABLED
          }));
        setCdpEvmBalances(mapped);
      })
      .catch(() => {
        if (active) setCdpEvmBalances([]);
      });
    return () => {
      active = false;
    };
  }, [cdp.isSignedIn, cdp.cdpEvmAddress, activeWallet?.provider]);

  const activeEvmAddress = isDevPopulated
    ? DEMO_WALLET_EVM
    : cdp.isSignedIn && cdp.cdpEvmAddress
      ? cdp.cdpEvmAddress
      : null;

  useEffect(() => {
    if (flow.name !== "add-funds") return;
    const addr =
      receiveNetwork === "solana"
        ? isPreviewActive
          ? (walletAddress ?? DEMO_WALLET_SOL_PRIMARY)
          : walletAddress
        : activeEvmAddress;
    if (!addr) {
      setReceiveQrDataUrl(null);
      return;
    }
    const uri = receiveNetwork === "solana" ? `solana:${addr}` : `ethereum:${addr}`;
    QRCode.toDataURL(uri, { width: 200, margin: 1 })
      .then(setReceiveQrDataUrl)
      .catch(() => {});
  }, [flow.name, walletAddress, activeEvmAddress, receiveNetwork, isPreviewActive]);

  const fetchReviewQuote = useCallback(
    async (rawQr: string, amountThb: number, settlementCurrency: "USDC" | "USDT" = "USDC") => {
      const seq = ++quoteSeqRef.current;
      setQuoteLoading(true);
      setQuoteError(null);
      try {
        if (paymentMode === "demo" || isPreviewActive) {
          const fx = liveFxRate ?? FX_THB_PER_USD;
          const base = Number((amountThb / fx).toFixed(4));
          const fee = Number((base * 0.05 + 0.1).toFixed(4));
          if (seq !== quoteSeqRef.current) return;
          setLiveQuote({
            quoteId: `preview-${Date.now()}`,
            quoteToken: "",
            settlementAmount: Number((base + fee).toFixed(4)),
            settlementCurrency,
            baseUsd: base,
            feeUsd: fee,
            fxRate: fx,
            beneficiaryName: null,
            expiresAtMs: Date.now() + 90_000,
            isLive: false,
          });
          setQuoteNowMs(Date.now());
          return;
        }

        if (paymentMode === "testnet") {
          const res = await fetch("/api/gaian/sandbox", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "quote",
              qrCode: rawQr,
              amountThb,
              chainId: 101,
              tokenSymbol: "USDC",
              fromAddress: walletAddress,
            }),
          });
          const data = (await res.json()) as {
            error?: string;
            quote?: {
              quoteId: string;
              expiresAt: number;
              cryptoAmountFormatted: string;
              exchangeRateThbPerUsd: number;
              providerFeeUsd: number;
            };
            quoteToken?: string;
          };
          if (!res.ok || !data.quote || !data.quoteToken) {
            throw new Error(data.error || "Could not fetch Gaian Devnet quote.");
          }
          const totalUsdc = Number.parseFloat(data.quote.cryptoAmountFormatted) || 0;
          const fee = data.quote.providerFeeUsd || 0;
          if (seq !== quoteSeqRef.current) return;
          setLiveQuote({
            quoteId: data.quote.quoteId,
            quoteToken: data.quoteToken,
            settlementAmount: totalUsdc,
            baseUsd: Math.max(0, Number((totalUsdc - fee).toFixed(4))),
            feeUsd: fee,
            fxRate: data.quote.exchangeRateThbPerUsd || FX_THB_PER_USD,
            beneficiaryName: null,
            expiresAtMs: data.quote.expiresAt || Date.now() + 90_000,
            isLive: true,
          });
          setQuoteNowMs(Date.now());
          return;
        }

        const useLiveProd = productionEnabled;
        const res = await fetch(useLiveProd ? "/api/gaian/production" : "/api/gaian/onboarding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            useLiveProd
              ? { action: "quote", qrCode: rawQr, amountThb, settlementCurrency }
              : { action: "previewQuote", qrCode: rawQr, amountThb }
          ),
        });
        const d = (await res.json()) as {
          error?: string;
          quote?: {
            quoteId?: string;
            quoteToken?: string;
            settlementAmount?: number | string;
            settlementBaseUsd?: number | string;
            feeUsd?: number;
            protocolFeeUsd?: number | string;
            minimumFeeUsd?: number | string;
            tenantFeeUsd?: number | string;
            totalFeeUsd?: number;
            fxRate?: number;
            exchangeRate?: string;
            beneficiaryName?: string | null;
          };
        };
        if (!res.ok || !d.quote) {
          throw new Error(d.error || "Could not fetch Gaian quote.");
        }
        const total = Number(d.quote.settlementAmount ?? 0);
        const componentFee =
          (Number(d.quote.protocolFeeUsd ?? 0) || 0) +
          (Number(d.quote.minimumFeeUsd ?? 0) || 0) +
          (Number(d.quote.tenantFeeUsd ?? 0) || 0);
        const fee = Number(d.quote.feeUsd ?? d.quote.totalFeeUsd ?? 0) || componentFee;
        const base = Number(d.quote.settlementBaseUsd ?? 0) || Math.max(0, total - fee);
        const fx =
          d.quote.fxRate ?? (Number.parseFloat(d.quote.exchangeRate || "0") || FX_THB_PER_USD);
        if (seq !== quoteSeqRef.current) return;
        setLiveQuote({
          quoteId: d.quote.quoteId || `prod-preview-${Date.now()}`,
          quoteToken: d.quote.quoteToken || "",
          settlementAmount: total,
          settlementCurrency,
          baseUsd: base,
          feeUsd: fee,
          fxRate: fx,
          beneficiaryName:
            d.quote.beneficiaryName && d.quote.beneficiaryName !== "UNKNOWN"
              ? d.quote.beneficiaryName
              : null,
          expiresAtMs: Date.now() + 90_000,
          isLive: true,
        });
        setQuoteNowMs(Date.now());
      } catch (err) {
        if (seq !== quoteSeqRef.current) return;
        setLiveQuote(null);
        setQuoteError(err instanceof Error ? err.message : "Failed to fetch live quote.");
      } finally {
        if (seq === quoteSeqRef.current) setQuoteLoading(false);
      }
    },
    [paymentMode, productionEnabled, walletAddress]
  );

  useEffect(() => {
    if (flow.name !== "review") {
      setLiveQuote(null);
      setShortfallQuote(null);
      setQuoteError(null);
      return;
    }
    setConfirmError(null);
    setConfirmNotice(null);
    const estUsdNeeded = Number((flow.amountThb / (liveFxRate || FX_THB_PER_USD) * 1.06).toFixed(4));
    const preferUsdt =
      paymentMode === "production" &&
      mainnetBalances &&
      mainnetBalances.usdc < estUsdNeeded &&
      mainnetBalances.usdt >= estUsdNeeded;
    fetchReviewQuote(flow.rawQr, flow.amountThb, preferUsdt ? "USDT" : "USDC");
  }, [flow, fetchReviewQuote]);

  useEffect(() => {
    if (flow.name !== "review" || !liveQuote) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setQuoteNowMs(now);
    }, 1000);
    return () => window.clearInterval(id);
  }, [flow.name, liveQuote]);

  // Auto-refresh expired quote on Review so users never hit a manual 2-tap failure
  useEffect(() => {
    if (flow.name !== "review" || !liveQuote || quoteLoading) return;
    if (quoteNowMs >= liveQuote.expiresAtMs && !submittingRef.current) {
      fetchReviewQuote(flow.rawQr, flow.amountThb, liveQuote.settlementCurrency ?? "USDC");
    }
  }, [flow, liveQuote, quoteNowMs, quoteLoading, fetchReviewQuote]);

  // Keyboard shortcuts: Escape closes sheets/modals; numeric keys work on Amount screen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (portfolioSheetOpen) setPortfolioSheetOpen(false);
        else if (addWalletOpen) setAddWalletOpen(false);
        else if (onboardingModalOpen) setOnboardingModalOpen(false);
        return;
      }
      if (flow.name !== "amount") return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^[0-9]$/.test(e.key) || e.key === ".") {
        pressNumpad(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        pressNumpad("del");
      } else if (e.key === "Enter") {
        const val = Number.parseFloat(numStr) || 0;
        if (Number.isFinite(val) && val > 0) {
          setDetailsExpanded(false);
          setFlow({
            name: "review",
            identity: flow.identity,
            emoji: flow.emoji,
            rawQr: flow.rawQr,
            parsed: flow.parsed,
            amountThb: val,
          });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [portfolioSheetOpen, addWalletOpen, onboardingModalOpen, flow, numStr]);

  // Fetch real DFlow shortfall quote when review total exceeds spendable USDC
  useEffect(() => {
    if (flow.name !== "review" || !walletAddress || paymentMode !== "production") {
      setShortfallQuote(null);
      return;
    }
    const fxRate = liveQuote?.fxRate ?? FX_THB_PER_USD;
    const baseUsd = liveQuote?.baseUsd ?? Number((flow.amountThb / fxRate).toFixed(4));
    const feeUsd = liveQuote?.feeUsd ?? Number(Math.max(0.1, baseUsd * 0.05 + 0.1).toFixed(4));
    const totalUsd = liveQuote?.settlementAmount ?? Number((baseUsd + feeUsd).toFixed(4));
    const avail = mainnetBalances ? mainnetBalances.usdc : 0;
    const shortfall = totalUsd - avail;
    if (shortfall <= 0.001 || !autoConvertEnabled) {
      setShortfallQuote(null);
      return;
    }
    let cancelled = false;
    setShortfallLoading(true);
    requestShortfallDFlowQuote({
      inputSymbol: "SOL",
      inputMint: DFLOW_TOKENS.SOL.mint,
      shortfallUsdc: shortfall,
      userPublicKey: walletAddress,
      slippageBps: 50,
    })
      .then((q) => {
        if (!cancelled) setShortfallQuote(q);
      })
      .catch(() => {
        if (!cancelled) setShortfallQuote(null);
      })
      .finally(() => {
        if (!cancelled) setShortfallLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [flow, walletAddress, paymentMode, liveQuote, mainnetBalances, autoConvertEnabled]);

  // Fetch real DFlow manual convert quote when Convert view is open
  useEffect(() => {
    if (flow.name !== "convert" || !walletAddress || convertSolAmount <= 0) return;
    let cancelled = false;
    setManualConvertLoading(true);
    setManualConvertError(null);
    requestDFlowQuote({
      inputSymbol: "SOL",
      inputMint: DFLOW_TOKENS.SOL.mint,
      inputAmountUi: convertSolAmount,
      userPublicKey: walletAddress,
      slippageBps: 50,
    })
      .then((q) => {
        if (!cancelled) setManualConvertQuote(q);
      })
      .catch((err) => {
        if (!cancelled) {
          setManualConvertQuote(null);
          setManualConvertError(err instanceof Error ? err.message : "Could not fetch DFlow quote.");
        }
      })
      .finally(() => {
        if (!cancelled) setManualConvertLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [flow.name, walletAddress, convertSolAmount]);

  // Camera scanner lifecycle on Scan & Pay
  useEffect(() => {
    if (flow.name !== "scan" || !cameraActive) return;
    let cancelled = false;
    let started = false;
    let scanner: { stop: () => Promise<void>; clear: () => void } | null = null;
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const instance = new Html5Qrcode("d2-qr-reader");
        scanner = instance;
        await instance.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 200, height: 200 } },
          (decoded) => {
            if (cancelled) return;
            setCameraActive(false);
            openQrPayload(decoded);
          },
          () => {}
        );
        if (cancelled) {
          try {
            await instance.stop();
            instance.clear();
          } catch {
            // ignore cleanup errors if unmounted during start
          }
          return;
        }
        started = true;
      } catch (err) {
        if (!cancelled) {
          setCameraActive(false);
          setQrError(err instanceof Error ? err.message : "Camera unavailable in this browser.");
        }
      }
    })();
    return () => {
      cancelled = true;
      if (scanner && started) {
        try {
          Promise.resolve(scanner.stop())
            .then(() => {
              try {
                scanner?.clear();
              } catch {
                // ignore
              }
            })
            .catch(() => {});
        } catch {
          // html5-qrcode throws synchronously if not running
        }
      }
    };
  }, [flow.name, cameraActive]);

  async function handleQrImageUpload(file: File) {
    setQrError(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const reader = new Html5Qrcode("d2-qr-file-tmp");
      const decoded = await reader.scanFile(file, false);
      reader.clear();
      openQrPayload(decoded);
    } catch {
      setQrError("Could not detect a valid Thai PromptPay QR in that image.");
    }
  }

  async function handleVerifyWalletOwnership() {
    if (!activeWallet) return;
    setVerifyingWallet(true);
    setWalletVerifyNotice(null);
    try {
      if (activeWallet.provider !== "coinbase-cdp") {
        const cRes = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "challenge",
            walletAddress: activeWallet.address,
          }),
        });
        const cData = (await cRes.json()) as {
          error?: string;
          challenge?: {
            walletAddress: string;
            message: string;
            challengeToken: string;
            expiresAt: number;
          };
        };
        if (!cRes.ok || !cData.challenge?.message || !cData.challenge?.challengeToken) {
          throw new Error(cData.error || "Could not start wallet verification.");
        }
        const adapter = await getActiveAdapter();
        if (!adapter?.signMessage) {
          throw new Error(`${activeWallet.label} does not support message signing in this browser.`);
        }
        const sigBase64 = await adapter.signMessage(cData.challenge.message);
        const lRes = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "linkAccount",
            walletAddress: activeWallet.address,
            authProvider: activeWallet.provider,
            externalSignature: sigBase64,
            challengeMessage: cData.challenge.message,
            challengeToken: cData.challenge.challengeToken,
            challengeExpiresAt: cData.challenge.expiresAt,
          }),
        });
        const lData = (await lRes.json()) as { error?: string };
        if (!lRes.ok) throw new Error(lData.error || "Wallet verification failed.");
        adaptersRef.current.set(activeWallet.address, adapter);
        setServerVerifiedAddress(activeWallet.address);
        setVerifiedWallets((prev) => ({ ...prev, [activeWallet.address]: true }));
        await refreshIdentityStatus();
        setWalletVerifyNotice("Wallet ownership verified.");
      } else {
        setServerVerifiedAddress(activeWallet.address);
        setVerifiedWallets((prev) => ({ ...prev, [activeWallet.address]: true }));
        setWalletVerifyNotice("Embedded wallet verified via session.");
      }
    } catch (err) {
      setWalletVerifyNotice(err instanceof Error ? err.message : "Verification cancelled.");
    } finally {
      setVerifyingWallet(false);
    }
  }

  function handleSwitchWallet() {
    if (effectiveConnectedWallets.length < 2 || submittingRef.current) return;
    setIsSwitchingCard(true);
    setTimeout(() => {
      setActiveWalletIdx((idx) => (idx + 1) % effectiveConnectedWallets.length);
      setIsSwitchingCard(false);
    }, 140);
  }

  // Automatically poll server-side reconciliation for in-flight Mainnet orders with an on-chain tx
  useEffect(() => {
    if (!pendingRecoveryOrder || pendingRecoveryOrder.environment !== "production") return;
    if (!pendingRecoveryOrder.txHash) return;

    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch("/api/orders?env=production");
        if (!res.ok || cancelled) return;
        const d = (await res.json()) as {
          pendingRecovery?: Array<{
            orderId: string;
            providerOrderId?: string | null;
            onChainTxSig?: string | null;
            amountThb: number;
            recipientName: string;
            createdAt: number;
          }>;
        };
        const stillPending = (d.pendingRecovery ?? []).some(
          (o) => (o.providerOrderId || o.orderId) === pendingRecoveryOrder.orderId
        );
        if (!stillPending && !cancelled) {
          setPendingRecoveryOrder(null);
          setRecoveryNotice("Payment settled automatically and added to Activity.");
          const actRes = await fetch("/api/activity");
          if (actRes.ok && !cancelled) {
            const actData = (await actRes.json()) as SessionActivityState;
            if (Array.isArray(actData.records)) setActivityState(actData);
          }
        }
      } catch {
        // transient poll error; next interval will retry
      }
    }, 6000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pendingRecoveryOrder]);

  async function handleCdpSignOut() {
    setSigningOutCdp(true);
    setWalletConnectError(null);
    try {
      const cdpAddr = cdp.cdpSolanaAddress;
      await cdp.signOut();
      if (cdpAddr) {
        adaptersRef.current.delete(cdpAddr);
        setConnectedWallets((prev) => {
          const next = prev.filter((w) => w.address !== cdpAddr);
          try {
            if (next.length > 0) {
              window.localStorage.setItem(D2_WALLETS_KEY, JSON.stringify(next));
            } else {
              window.localStorage.removeItem(D2_WALLETS_KEY);
            }
          } catch {
            // ignore storage errors
          }
          return next;
        });
        setActiveWalletIdx(0);
        if (serverVerifiedAddress === cdpAddr) {
          setServerVerifiedAddress(null);
        }
      }
    } catch (err) {
      setWalletConnectError(err instanceof Error ? err.message : "Could not sign out.");
    } finally {
      setSigningOutCdp(false);
    }
  }

  async function handleConnectDiscoveredWallet(entry: DiscoveredWalletEntry) {
    setWalletConnectError(null);
    setConnectingProvider(entry.slug);
    try {
      const adapter: WalletAdapter = entry.walletStandard
        ? new WalletStandardAdapter(entry)
        : new ExternalSolanaWalletAdapter(entry.slug === "solflare" ? "solflare" : "phantom");
      const addr = await adapter.connect();
      adaptersRef.current.set(addr, adapter);
      registerWallet(
        {
          id: `${entry.slug}-${addr}`,
          label: entry.name,
          address: addr,
          provider: entry.slug,
          iconUrl: entry.iconUrl,
        },
        true
      );
      setAddWalletOpen(false);

      // Automatically complete one-time Ed25519 ownership verification on connect
      if (serverVerifiedAddress !== addr && adapter.signMessage) {
        try {
          const cRes = await fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "challenge", walletAddress: addr }),
          });
          const cData = (await cRes.json()) as {
            challenge?: {
              walletAddress: string;
              message: string;
              challengeToken: string;
              expiresAt: number;
            };
          };
          if (cRes.ok && cData.challenge?.message && cData.challenge?.challengeToken) {
            const sigBase64 = await adapter.signMessage(cData.challenge.message);
            const lRes = await fetch("/api/orders", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "linkAccount",
                walletAddress: addr,
                authProvider: entry.slug,
                externalSignature: sigBase64,
                challengeMessage: cData.challenge.message,
                challengeToken: cData.challenge.challengeToken,
                challengeExpiresAt: cData.challenge.expiresAt,
              }),
            });
            if (lRes.ok) {
              setServerVerifiedAddress(addr);
              setVerifiedWallets((prev) => ({ ...prev, [addr]: true }));
              await refreshIdentityStatus();
              const actRes = await fetch("/api/activity");
              if (actRes.ok) {
                const actData = (await actRes.json()) as SessionActivityState;
                if (Array.isArray(actData.records)) setActivityState(actData);
              }
            }
          }
        } catch {
          // User may cancel the optional sign-in prompt; wallet remains connected and verifiable later
        }
      }
    } catch (err) {
      setWalletConnectError(err instanceof Error ? err.message : "Could not connect wallet.");
    } finally {
      setConnectingProvider(null);
    }
  }

  const effectiveBalances = useMemo(() => {
    if (!isDevPopulated) return mainnetBalances;
    if (demoUsdcSpent <= 0) return DEMO_MAINNET_BALANCES;
    const adjustedUsdc = Math.max(0, Number((DEMO_MAINNET_BALANCES.usdc - demoUsdcSpent).toFixed(2)));
    return {
      ...DEMO_MAINNET_BALANCES,
      usdc: adjustedUsdc,
      assets: DEMO_MAINNET_BALANCES.assets.map((a) =>
        a.symbol === "USDC" ? { ...a, balanceUi: adjustedUsdc, estimatedUsdcValue: adjustedUsdc } : a
      ),
    };
  }, [isDevPopulated, mainnetBalances, demoUsdcSpent]);
  const effectiveEvmBalances = isDevPopulated ? DEMO_EVM_BALANCES : cdpEvmBalances;
  const spendableUsdc = isDevPopulated
    ? (effectiveBalances?.usdc ?? 0)
    : paymentMode === "demo"
      ? (activityState?.balanceUsd ?? 94.5)
      : paymentMode === "testnet"
        ? devnetUsdcBalance
        : (mainnetBalances?.usdc ?? 0);
  const solBalance = effectiveBalances ? effectiveBalances.sol : 0;
  const fallbackOtherTokensUsd = isDevPopulated
    ? (effectiveBalances?.assets ?? []).reduce(
        (sum, a) => sum + (a.estimatedUsdcValue ?? 0),
        0
      ) +
      effectiveEvmBalances.reduce((sum, e) => sum + e.balanceUi, 0)
    : paymentMode === "production" && mainnetBalances
      ? mainnetBalances.assets.reduce(
          (sum, a) => sum + (a.eligible && typeof a.estimatedUsdcValue === "number" ? a.estimatedUsdcValue : 0),
          0
        )
      : 0;
  const otherTokensUsd = homeLiveOtherTokensUsd ?? fallbackOtherTokensUsd;

  useEffect(() => {
    setHomeLiveOtherTokensUsd(null);
    setHeldPortfolioValuation(null);
    setHeldPortfolioAssets([]);
    setHeldPortfolioTotalUsd(null);
    setHeldPortfolioTotalThb(null);

    const inputs: AssetValuationInput[] = [];
    if (spendableUsdc > 0) {
      inputs.push({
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
      });
    }
    for (const asset of effectiveBalances?.assets ?? []) {
      if (asset.mint === DFLOW_TOKENS.USDC.mint || asset.balanceUi <= 0) continue;
      inputs.push({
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
      });
    }
    for (const evm of effectiveEvmBalances) {
      if (evm.balanceUi <= 0) continue;
      inputs.push({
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
      });
    }

    if (inputs.length === 0) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      fetch("/api/market-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "valuate", assets: inputs }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: PortfolioValuationResponse | null) => {
          if (!active || !data) return;
          const held = data.assets.filter((a) => a.balanceUi > 0);
          const totalOther = held
            .filter((a) => !(a.chain === "solana" && a.symbol.toUpperCase() === "USDC"))
            .reduce((sum, a) => sum + (a.usdValue ?? 0), 0);
          setHomeLiveOtherTokensUsd(totalOther > 0 ? totalOther : null);
          setHeldPortfolioValuation(data);
          setHeldPortfolioAssets(held);
          setHeldPortfolioTotalUsd(data.totalPortfolioUsd);
          setHeldPortfolioTotalThb(data.totalPortfolioThb);
        })
        .catch(() => {});
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [appMode, spendableUsdc, effectiveBalances, effectiveEvmBalances]);

  const cleanRecords = useMemo(() => {
    if (isPreviewActive) {
      return [...demoExtraActivity, ...DEMO_ACTIVITY];
    }
    const targetScope =
      paymentMode === "production" ? "mainnet" : paymentMode === "testnet" ? "devnet" : "demo";
    const allRecords = activityState?.records ?? [];
    const scoped = allRecords.filter((r) => {
      if (/us bank \(ach\)/i.test(r.providerRecipientName)) return false;
      const scope = r.networkScope ?? "demo";
      if (scope !== targetScope) return false;
      if (walletAddress) {
        if (r.walletAddress) return r.walletAddress === walletAddress;
        // Legacy untagged records only appear for the server-verified session wallet
        if (targetScope !== "demo" && serverVerifiedAddress && serverVerifiedAddress !== walletAddress) {
          return false;
        }
      }
      return true;
    });
    return scoped;
  }, [activityState, paymentMode, walletAddress, serverVerifiedAddress, isPreviewActive, demoExtraActivity]);

  const activePendingOrder =
    pendingRecoveryOrder &&
    (!pendingRecoveryOrder.walletAddress ||
      !walletAddress ||
      pendingRecoveryOrder.walletAddress === walletAddress)
      ? pendingRecoveryOrder
      : null;

  async function executeManualConvert() {
    if (!manualConvertQuote) return;
    setManualConvertSubmitting(true);
    setManualConvertError(null);
    setManualConvertNotice(null);
    try {
      const isLiveProdSwap = paymentMode === "production" && productionEnabled;
      if (isLiveProdSwap) {
        const adapter = await getActiveAdapter();
        if (!adapter || !walletAddress || !manualConvertQuote.unsignedTransactionBase64) {
          throw new Error("Connect a verified Mainnet wallet first.");
        }
        const signedTx = await adapter.signTransaction(
          manualConvertQuote.unsignedTransactionBase64,
          walletAddress
        );
        const bRes = await fetch("/api/dflow", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "broadcast",
            signedTransactionBase64: signedTx,
            quote: manualConvertQuote,
            swapToken: manualConvertQuote.swapToken,
          }),
        });
        const bData = (await bRes.json()) as {
          error?: string;
          result?: { signature: string };
        };
        if (!bRes.ok || !bData.result?.signature) {
          throw new Error(bData.error || "DFlow Mainnet swap failed.");
        }
        refreshActiveBalances(walletAddress, paymentMode);
        setManualConvertNotice(
          `Mainnet swap confirmed (${manualConvertQuote.inputAmountUi} ${manualConvertQuote.inputSymbol} → ~${manualConvertQuote.estimatedUsdc.toFixed(4)} USDC). Sig: ${bData.result.signature.slice(0, 8)}...`
        );
        return;
      }

      const adapter = await getActiveAdapter();
      const sim = await executeSafeDFlowConversion({
        adapter,
        quote: manualConvertQuote,
        availableSourceUi: solBalance,
        idempotencyKey: `d2_manual_${manualConvertQuote.inputMint}_${manualConvertQuote.inputAmountUi}_${Date.now()}`,
      });
      setManualConvertNotice(
        `Dry-run simulation complete (${sim.inputAmountUi} ${sim.inputSymbol} → ~${sim.simulatedUsdcReceived.toFixed(4)} USDC). Spendable balances were not modified.`
      );
    } catch (err) {
      setManualConvertError(err instanceof Error ? err.message : "Conversion failed.");
    } finally {
      setManualConvertSubmitting(false);
    }
  }

  async function resumePendingOrder() {
    if (!pendingRecoveryOrder) return;
    setResumingPending(true);
    setRecoveryNotice(null);
    try {
      const apiBase =
        pendingRecoveryOrder.environment === "production"
          ? "/api/gaian/production"
          : "/api/gaian/sandbox";
      const res = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "getOrderStatus",
          orderId: pendingRecoveryOrder.orderId,
          orderToken: pendingRecoveryOrder.orderToken,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        status?: { status: number; statusLabel: string };
      };
      if (!res.ok) throw new Error(data.error || "Could not check order status.");
      const code = data.status?.status;
      if (code === 10) {
        // Confirmed Gaian merchant settlement
        if (pendingRecoveryOrder.serverOrderId) {
          fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "transition",
              orderId: pendingRecoveryOrder.serverOrderId,
              toStatus: "MERCHANT_SETTLED",
              note: "Reconciled Gaian PromptPay settlement",
            }),
          }).catch(() => {});
        }
        setRecoveryNotice(
          `Order ${pendingRecoveryOrder.orderId.slice(0, 8)}… settled with PromptPay merchant.`
        );
        savePendingRecovery(null);
        if (walletAddress) refreshActiveBalances(walletAddress, paymentMode);
      } else if (code === 20 || code === 21 || code === 22) {
        if (pendingRecoveryOrder.serverOrderId && !pendingRecoveryOrder.txHash) {
          fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "transition",
              orderId: pendingRecoveryOrder.serverOrderId,
              toStatus: "FAILED_NO_FUNDS_MOVED",
              errorMessage: `Order expired/failed (${data.status?.statusLabel ?? code}) before deposit.`,
              note: "Reconciled expired Gaian order with zero USDC moved",
            }),
          }).catch(() => {});
        }
        setRecoveryNotice(
          `Order ${pendingRecoveryOrder.orderId.slice(0, 8)}… expired/failed (${data.status?.statusLabel ?? code}).`
        );
        savePendingRecovery(null);
      } else {
        setRecoveryNotice(
          `Order ${pendingRecoveryOrder.orderId.slice(0, 8)}… is still ${data.status?.statusLabel ?? "pending"}.`
        );
      }
    } catch (err) {
      setRecoveryNotice(err instanceof Error ? err.message : "Status check failed.");
    } finally {
      setResumingPending(false);
    }
  }

  async function resumeAndPayPendingOrder() {
    if (!activePendingOrder || submittingRef.current) return;
    const reportResumeError = (msg: string) => {
      setRecoveryNotice(msg);
      setConfirmError(msg);
    };
    setRecoveryNotice(null);
    setConfirmError(null);
    setConfirmNotice(null);

    if (activePendingOrder.environment === "production" && !productionEnabled) {
      reportResumeError("PromptPay payments are temporarily unavailable. Please try again shortly.");
      return;
    }
    const targetAddress = walletAddress;
    if (!targetAddress) {
      reportResumeError("Connect your verified wallet before resuming this order.");
      return;
    }
    if (activePendingOrder.environment === "production" && serverVerifiedAddress !== targetAddress) {
      reportResumeError(
        "Wallet ownership verification required for this wallet. Verify it in Account first."
      );
      return;
    }

    submittingRef.current = true;
    setResumingPay(true);
    try {
      const adapter = await getActiveAdapter();
      if (!adapter) {
        throw new Error("Wallet adapter unavailable. Reconnect Phantom in Add wallet.");
      }
      const apiBase =
        activePendingOrder.environment === "production"
          ? "/api/gaian/production"
          : "/api/gaian/sandbox";
      const stRes0 = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "getOrderStatus",
          orderId: activePendingOrder.orderId,
          orderToken: activePendingOrder.orderToken,
        }),
      });
      const stData0 = (await stRes0.json()) as {
        error?: string;
        status?: {
          status: number;
          statusLabel: string;
          settlementAmount?: string | number;
          exchangeRate?: string | number;
        };
      };
      if (!stRes0.ok || !stData0.status) {
        throw new Error(stData0.error || "Could not verify existing order status.");
      }
      if (stData0.status.status === 10) {
        await resumePendingOrder();
        return;
      }
      if (stData0.status.status !== 1) {
        await resumePendingOrder();
        throw new Error(
          `Existing order is no longer awaiting deposit (${stData0.status.statusLabel}).`
        );
      }

      setFlow({
        name: "processing",
        displayLabel: activePendingOrder.recipientName,
        amountThb: activePendingOrder.amountThb,
        totalUsd: Number(stData0.status.settlementAmount ?? 1.84),
      });
      setProcessingStatusText("Preparing existing order USDC transfer...");
      const prepRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepareGasless",
          orderId: activePendingOrder.orderId,
          orderToken: activePendingOrder.orderToken || undefined,
          userAddress: targetAddress,
        }),
      });
      const prepData = (await prepRes.json()) as {
        error?: string;
        orderToken?: string;
        gasMethod?: "direct-sol" | "candide-kora";
        sponsoredTx?: { feePayerAddress: string; unsignedTransactionBase64: string };
        prepared?: { feePayerAddress: string; unsignedTransactionBase64: string };
      };
      const txToSign = prepData.sponsoredTx || prepData.prepared;
      const effectiveOrderToken = prepData.orderToken || activePendingOrder.orderToken;
      if (!prepRes.ok || !txToSign || !effectiveOrderToken) {
        throw new Error(prepData.error || "Failed to prepare existing order transaction.");
      }
      const resolvedGasMethod =
        prepData.gasMethod === "direct-sol" ? "Direct SOL" : "Candide Kora (0 SOL)";

      setProcessingStatusText(`Approve payment in ${adapter.meta.displayName}...`);
      const signedTx = await adapter.signTransaction(
        txToSign.unsignedTransactionBase64,
        txToSign.feePayerAddress
      );

      setProcessingStatusText("Broadcasting USDC transfer...");
      const subRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submitGasless",
          orderId: activePendingOrder.orderId,
          orderToken: effectiveOrderToken,
          partiallySignedTransaction: signedTx,
        }),
      });
      const subData = (await subRes.json()) as {
        error?: string;
        submission?: { onChainTxHash: string };
      };
      if (!subRes.ok || !subData.submission?.onChainTxHash) {
        throw new Error(subData.error || "On-chain broadcast failed.");
      }
      const txHash = subData.submission.onChainTxHash;
      savePendingRecovery({
        ...activePendingOrder,
        orderToken: effectiveOrderToken,
        txHash,
      });

      if (activePendingOrder.serverOrderId) {
        fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "transition",
            orderId: activePendingOrder.serverOrderId,
            toStatus: "ONCHAIN_CONFIRMED",
            onChainTxSig: txHash,
            note: `${resolvedGasMethod} broadcast confirmed (resumed existing order)`,
          }),
        }).catch(() => {});
      }

      setProcessingStatusText("Verifying on-chain transfer with Gaian...");
      await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verifyOrder",
          orderId: activePendingOrder.orderId,
          orderToken: effectiveOrderToken,
          transactionHash: txHash,
        }),
      });

      setProcessingStatusText("Confirming PromptPay settlement...");
      let settled = false;
      let terminalError: string | null = null;
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        const stRes = await fetch(apiBase, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "getOrderStatus",
            orderId: activePendingOrder.orderId,
            orderToken: effectiveOrderToken,
          }),
        });
        const stData = (await stRes.json()) as {
          status?: { status: number; statusLabel: string };
        };
        const code = stData.status?.status;
        if (code === 10) {
          settled = true;
          break;
        }
        if (code === 20 || code === 21 || code === 22) {
          terminalError = `Order ended with status ${code} (${stData.status?.statusLabel ?? "Failed"}).`;
          break;
        }
      }

      if (!settled) {
        if (activePendingOrder.serverOrderId && terminalError) {
          fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "transition",
              orderId: activePendingOrder.serverOrderId,
              toStatus: "FAILED_ONCHAIN_REFUND_NEEDED",
              errorMessage: terminalError,
              note: "On-chain transfer confirmed; downstream PromptPay payout failed",
            }),
          }).catch(() => {});
        }
        if (terminalError) savePendingRecovery(null);
        throw new Error(
          terminalError || "Settlement confirmation timed out. Check order status before retrying."
        );
      }

      if (activePendingOrder.serverOrderId) {
        fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "transition",
            orderId: activePendingOrder.serverOrderId,
            toStatus: "MERCHANT_SETTLED",
            note: "Gaian PromptPay settlement confirmed",
          }),
        }).catch(() => {});
      }

      const settledUsd = Number(stData0.status.settlementAmount ?? 1.8391);
      savePendingRecovery(null);
      refreshActiveBalances(targetAddress, paymentMode);

      const nowTime = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const recRes = await fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recordRealTestnetPayment",
          record: {
            emoji: "🏪",
            providerRecipientName: activePendingOrder.recipientName,
            identifierLabel: "PromptPay",
            matchKey: null,
            rememberEligible: false,
            amountThb: activePendingOrder.amountThb,
            feeUsd: 0.18,
            amountUsd: settledUsd,
            networkScope: activePendingOrder.environment === "production" ? "mainnet" : "devnet",
            time: `Today, ${nowTime}`,
            ref: activePendingOrder.orderId,
            onChainTxSig: txHash,
            walletAddress: targetAddress,
          },
        }),
      });
      const recData = (await recRes.json()) as { state?: SessionActivityState };
      if (recData.state) setActivityState(recData.state);

      setReceiptDetailsExpanded(false);
      setCopiedReceipt(false);
      setFlow({
        name: "receipt",
        merchant: activePendingOrder.recipientName,
        identifier: "PromptPay",
        amountThb: activePendingOrder.amountThb,
        totalUsd: settledUsd,
        providerFeeUsd: 0.18,
        networkFeeLabel:
          resolvedGasMethod === "Direct SOL" ? "0.000005 SOL" : "0 SOL (Candide Kora)",
        ref: activePendingOrder.orderId,
        time: `Today, ${nowTime}`,
        isSimulated: false,
        onChainTxSig: txHash,
        gasMethodLabel: resolvedGasMethod,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not resume existing order.";
      reportResumeError(msg);
      setTab("home");
      setFlow({ name: "tabs" });
    } finally {
      submittingRef.current = false;
      setResumingPay(false);
    }
  }

  async function executePayment(params: {
    identity: RecipientIdentity;
    emoji: string;
    rawQr: string;
    parsed: ParsedPromptPayQr;
    amountThb: number;
    totalUsd: number;
    providerFeeUsd: number;
    recipientDisplay: string;
    networkFeeLabel: string;
    gasMethodLabel: string;
    selectedRoute?: NormalizedPaymentRoute | null;
  }) {
    if (submittingRef.current) return;
    setConfirmError(null);
    setConfirmNotice(null);

    const isLiveProduction = paymentMode === "production" && productionEnabled;
    const isLiveTestnet = paymentMode === "testnet";

    // Simulated receipts are ONLY allowed in explicit Demo mode or isolated Preview Mode; disabled Mainnet must NEVER show simulated success
    if (paymentMode === "demo" || isPreviewActive) {
      if (isPreviewActive) {
        const refCode = `SIM-${Math.round(params.amountThb)}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
        const timeStr = formatShortTime(new Date(), locale);
        const routeNetworkFeeUsdc =
          params.selectedRoute?.gasAbstractionMode === "kora-0-sol-spl-gas"
            ? Number((params.selectedRoute.networkFeeUsd ?? 0.01).toFixed(4))
            : undefined;
        setFlow({
          name: "processing",
          displayLabel: params.recipientDisplay,
          amountThb: params.amountThb,
          totalUsd: params.totalUsd,
        });
        setProcessingStatusText(
          params.selectedRoute?.gasAbstractionMode === "kora-0-sol-spl-gas"
            ? "Simulating Candide Kora (0-SOL) PromptPay settlement…"
            : "Simulating PromptPay settlement…"
        );
        await new Promise((r) => setTimeout(r, 650));
        setDemoUsdcSpent((prev) => Number((prev + params.totalUsd).toFixed(2)));
        setDemoExtraActivity((prev) => [
          {
            id: `demo_${Date.now()}`,
            emoji: params.emoji,
            providerRecipientName: params.recipientDisplay,
            identifierLabel: params.identity.identifierLabel,
            matchKey: params.identity.matchKey,
            rememberEligible: params.identity.rememberEligible,
            amountThb: params.amountThb,
            feeUsd: params.providerFeeUsd,
            amountUsd: params.totalUsd,
            time: timeStr,
            createdAt: Date.now(),
            status: "Simulated",
            ref: refCode,
            kind: "pay",
            isSimulated: true,
            networkScope: "mainnet",
            networkFeeUsdc: routeNetworkFeeUsdc,
            networkFeeLabel: params.networkFeeLabel,
            gasMethodLabel: params.gasMethodLabel,
            walletAddress: DEMO_WALLET_SOL_PRIMARY,
            rawQr: params.rawQr,
          },
          ...prev,
        ]);
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(14);
        }
        setReceiptDetailsExpanded(false);
        setCopiedReceipt(false);
        setFlow({
          name: "receipt",
          merchant: params.recipientDisplay,
          identifier: params.identity.identifierLabel,
          amountThb: params.amountThb,
          totalUsd: params.totalUsd,
          providerFeeUsd: params.providerFeeUsd,
          networkFeeLabel: params.networkFeeLabel,
          ref: refCode,
          time: timeStr,
          isTag29: !params.parsed.merchantName && !liveQuote?.beneficiaryName,
          isSimulated: true,
          gasMethodLabel: params.gasMethodLabel,
          kind: "pay",
          rawQr: params.rawQr,
          parsed: params.parsed,
          identity: params.identity,
          emoji: params.emoji,
        });
        return;
      }
      setReceiptDetailsExpanded(false);
      setCopiedReceipt(false);
      setFlow({
        name: "receipt",
        merchant: params.recipientDisplay,
        identifier: params.identity.identifierLabel,
        amountThb: params.amountThb,
        totalUsd: params.totalUsd,
        providerFeeUsd: params.providerFeeUsd,
        networkFeeLabel: params.networkFeeLabel,
        ref: `SIM-${Math.round(params.amountThb)}-${Date.now().toString(36).slice(-4).toUpperCase()}`,
        time: formatShortTime(new Date(), locale),
        isTag29: !params.parsed.merchantName && !liveQuote?.beneficiaryName,
        isSimulated: true,
        gasMethodLabel: params.gasMethodLabel,
        kind: "pay",
        rawQr: params.rawQr,
        parsed: params.parsed,
        identity: params.identity,
        emoji: params.emoji,
      });
      return;
    }

    if (paymentMode === "production" && !productionEnabled) {
      setConfirmError(
        "PromptPay payments are temporarily unavailable. Please try again shortly."
      );
      return;
    }

    if (!isLiveProduction && !isLiveTestnet) return;

    const targetAddress = walletAddress;
    const adapter = await getActiveAdapter();
    if (!adapter || !targetAddress) {
      setConfirmError("Connect a wallet before confirming a live payment.");
      return;
    }
    if (isLiveProduction && serverVerifiedAddress !== targetAddress) {
      setConfirmError(
        locale === "th"
          ? "กรุณายืนยันความเป็นเจ้าของกระเป๋าในหน้า บัญชี ก่อนจ่ายเงิน"
          : "Please verify your wallet once in Account before paying."
      );
      return;
    }
    if (!liveQuote || !liveQuote.quoteToken) {
      setConfirmError(
        locale === "th"
          ? "กำลังอัปเดตเรตล่าสุด กรุณารอสักครู่หรือแตะรีเฟรช"
          : "Updating live exchange rate — please wait a moment or tap refresh."
      );
      return;
    }
    if (liveQuote.expiresAtMs <= Date.now()) {
      setConfirmError(
        locale === "th"
          ? "เรตหมดอายุแล้ว กำลังอัปเดตเรตใหม่ให้คุณ…"
          : "Quote expired. Updating to the latest rate…"
      );
      await fetchReviewQuote(params.rawQr, params.amountThb, liveQuote.settlementCurrency ?? "USDC");
      return;
    }

    submittingRef.current = true;
    let swapSucceededThisAttempt = false;
    const route = params.selectedRoute ?? null;
    const isUsdtDirectRoute =
      isLiveProduction &&
      (route?.kind === "direct-solana-usdt" || route?.kind === "kora-gasless-solana-usdt");

    if (isUsdtDirectRoute && liveQuote.settlementCurrency !== "USDT") {
      submittingRef.current = false;
      setConfirmError("Refreshing quote for direct USDT settlement — please review and tap Pay.");
      await fetchReviewQuote(params.rawQr, params.amountThb, "USDT");
      return;
    }

    let availableSettlementBalance = isUsdtDirectRoute
      ? (mainnetBalances?.usdt ?? 0)
      : spendableUsdc;

    try {
      // Step 1/2 (Mainnet only): Execute DFlow Auto-Convert shortfall swap when planned route uses DFlow
      if (isLiveProduction && !isUsdtDirectRoute && availableSettlementBalance < liveQuote.settlementAmount) {
        if (!autoConvertEnabled) {
          throw new Error(
            `Insufficient Mainnet USDC (${availableSettlementBalance.toFixed(2)} available, ${liveQuote.settlementAmount.toFixed(2)} needed).`
          );
        }
        const shortfallNeeded = Math.max(0.05, liveQuote.settlementAmount - availableSettlementBalance);
        const swapInputMint =
          route?.kind === "dflow-swap-solana-usdc"
            ? route.sourceAssetAddressOrMint
            : DFLOW_TOKENS.SOL.mint;
        const swapInputSymbol =
          route?.kind === "dflow-swap-solana-usdc" ? route.sourceAssetSymbol : "SOL";
        let quoteToUse =
          shortfallQuote && shortfallQuote.inputMint === swapInputMint ? shortfallQuote : null;
        if (!quoteToUse || !quoteToUse.swapTokenExpiresAtMs || quoteToUse.swapTokenExpiresAtMs <= Date.now() + 5000) {
          quoteToUse = await requestShortfallDFlowQuote({
            inputSymbol: swapInputSymbol,
            inputMint: swapInputMint,
            shortfallUsdc: shortfallNeeded,
            userPublicKey: walletAddress,
            slippageBps: 50,
          });
          setShortfallQuote(quoteToUse);
        }
        if (!quoteToUse.unsignedTransactionBase64) {
          throw new Error("DFlow swap transaction unavailable. Please refresh quote.");
        }
        if (swapInputMint === DFLOW_TOKENS.SOL.mint && solBalance < quoteToUse.inputAmountUi) {
          throw new Error(`Insufficient SOL (${solBalance.toFixed(4)} available).`);
        }

        setFlow({
          name: "processing",
          displayLabel: params.recipientDisplay,
          amountThb: params.amountThb,
          totalUsd: liveQuote.settlementAmount,
        });
        setProcessingStatusText(
          `Step 1/2: Confirm DFlow ${quoteToUse.inputAmountUi.toFixed(4)} ${swapInputSymbol} → USDC swap in your wallet...`
        );
        const signedSwap = await adapter.signTransaction(
          quoteToUse.unsignedTransactionBase64,
          walletAddress
        );
        setProcessingStatusText("Step 1/2: Broadcasting DFlow swap on Solana Mainnet...");
        const bRes = await fetch("/api/dflow", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "broadcast",
            signedTransactionBase64: signedSwap,
            quote: quoteToUse,
            swapToken: quoteToUse.swapToken,
          }),
        });
        const bData = (await bRes.json()) as { error?: string; result?: { signature: string } };
        if (!bRes.ok || !bData.result?.signature) {
          throw new Error(bData.error || "Mainnet DFlow swap failed.");
        }
        swapSucceededThisAttempt = true;
        availableSettlementBalance += quoteToUse.minExpectedUsdc;
        try {
          const updated = await fetchMainnetBalances(walletAddress);
          setMainnetBalances(updated);
          if (updated.usdc > availableSettlementBalance) {
            availableSettlementBalance = updated.usdc;
          }
        } catch {
          // keep conservative post-swap estimate
        }
      }

      if (availableSettlementBalance < liveQuote.settlementAmount) {
        const sym = isUsdtDirectRoute ? "USDT" : "USDC";
        throw new Error(
          `Insufficient ${sym} (${availableSettlementBalance.toFixed(2)} available, ${liveQuote.settlementAmount.toFixed(2)} needed).`
        );
      }

      setFlow({
        name: "processing",
        displayLabel: params.recipientDisplay,
        amountThb: params.amountThb,
        totalUsd: liveQuote.settlementAmount,
      });

      const apiBase = isLiveProduction ? "/api/gaian/production" : "/api/gaian/sandbox";
      setProcessingStatusText(
        isLiveProduction ? "Creating Gaian production order..." : "Creating Gaian sandbox order..."
      );
      const placeRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "placeOrder",
          quoteId: liveQuote.quoteId,
          quoteToken: liveQuote.quoteToken,
          ...(isLiveProduction ? { amountThb: params.amountThb, qrCode: params.rawQr } : {}),
        }),
      });
      const placeData = (await placeRes.json()) as {
        error?: string;
        order?: { orderId: string; orderToken?: string };
        orderToken?: string;
      };
      const resolvedOrderToken = placeData.orderToken || placeData.order?.orderToken;
      if (!placeRes.ok || !placeData.order?.orderId || !resolvedOrderToken) {
        throw new Error(placeData.error || "Failed to place Gaian order.");
      }
      const orderId = placeData.order.orderId;

      let serverOrderId: string | null = null;
      try {
        const ordRes = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create",
            environment: isLiveProduction ? "production" : "testnet",
            idempotencyKey: liveQuote.quoteId,
            provider: isLiveProduction ? "gaian-production" : "gaian-sandbox",
            providerOrderId: orderId,
            recipientName: params.recipientDisplay,
            maskedIdentifier: params.identity.identifierLabel,
            rawQr: params.rawQr,
            amountThb: params.amountThb,
            settlementUsdc: liveQuote.settlementAmount,
            feeUsdc: liveQuote.feeUsd,
            fxRate: liveQuote.fxRate,
            status: "SUBMITTING",
          }),
        });
        const ordData = (await ordRes.json()) as { order?: { orderId: string } };
        if (ordData.order?.orderId) serverOrderId = ordData.order.orderId;
      } catch {
        // non-blocking
      }

      const pending: PendingOrderRecovery = {
        orderId,
        orderToken: resolvedOrderToken,
        amountThb: params.amountThb,
        recipientName: params.recipientDisplay,
        environment: isLiveProduction ? "production" : "testnet",
        walletAddress,
        createdAt: new Date().toISOString(),
      };
      savePendingRecovery(pending);

      setProcessingStatusText(
        `Preparing Solana ${isUsdtDirectRoute ? "USDT" : "USDC"} transfer...`
      );
      const preferredGasMethod =
        route?.gasAbstractionMode === "kora-0-sol-spl-gas"
          ? "candide-kora"
          : route?.gasAbstractionMode === "direct-native-gas"
            ? "direct-sol"
            : undefined;
      const prepRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepareGasless",
          orderId,
          orderToken: resolvedOrderToken,
          userAddress: walletAddress,
          ...(isLiveProduction && preferredGasMethod ? { preferredGasMethod } : {}),
        }),
      });
      const prepData = (await prepRes.json()) as {
        error?: string;
        gasMethod?: "direct-sol" | "candide-kora";
        sponsoredTx?: { feePayerAddress: string; unsignedTransactionBase64: string; estimatedUserFeeUsdc?: string };
        prepared?: { feePayerAddress: string; unsignedTransactionBase64: string; estimatedUserFeeUsdc?: string };
      };
      const txToSign = prepData.sponsoredTx || prepData.prepared;
      if (!prepRes.ok || !txToSign) {
        throw new Error(prepData.error || "Failed to prepare payment transaction.");
      }
      const resolvedGasMethod =
        prepData.gasMethod === "direct-sol" ? "Direct SOL" : "Candide Kora (0 SOL)";

      setProcessingStatusText(`Approve payment in ${adapter.meta.displayName}...`);
      let signedTx: string;
      try {
        signedTx = await adapter.signTransaction(
          txToSign.unsignedTransactionBase64,
          txToSign.feePayerAddress
        );
      } catch (signErr) {
        savePendingRecovery(null);
        throw new Error(
          signErr instanceof Error ? `Wallet signature cancelled: ${signErr.message}` : "Signature cancelled."
        );
      }

      setProcessingStatusText("Broadcasting USDC transfer...");
      const subRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submitGasless",
          orderId,
          orderToken: resolvedOrderToken,
          partiallySignedTransaction: signedTx,
        }),
      });
      const subData = (await subRes.json()) as {
        error?: string;
        submission?: { onChainTxHash: string };
      };
      if (!subRes.ok || !subData.submission?.onChainTxHash) {
        throw new Error(subData.error || "On-chain broadcast failed.");
      }
      const txHash = subData.submission.onChainTxHash;
      savePendingRecovery({ ...pending, txHash });

      if (serverOrderId) {
        fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "transition",
            orderId: serverOrderId,
            toStatus: "ONCHAIN_CONFIRMED",
            onChainTxSig: txHash,
            note: `${resolvedGasMethod} broadcast confirmed`,
          }),
        }).catch(() => {});
      }

      setProcessingStatusText(
        locale === "th" ? "กำลังยืนยันการโอนเงิน PromptPay…" : "Confirming PromptPay settlement…"
      );
      let settled = false;
      let terminalError: string | null = null;
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, i === 0 ? 600 : 1400));
        const stRes = await fetch(apiBase, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "getOrderStatus",
            orderId,
            orderToken: resolvedOrderToken,
          }),
        });
        const stData = (await stRes.json()) as {
          status?: { status: number; statusLabel: string };
        };
        const code = stData.status?.status;
        if (code === 10) {
          settled = true;
          break;
        }
        if (code === 20 || code === 21 || code === 22) {
          terminalError =
            locale === "th"
              ? `การโอนเงินไม่สำเร็จ (${stData.status?.statusLabel ?? "กรุณาลองใหม่"})`
              : `Payment could not be completed (${stData.status?.statusLabel ?? "Failed"}).`;
          break;
        }
      }

      if (!settled) {
        if (serverOrderId && terminalError) {
          fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "transition",
              orderId: serverOrderId,
              toStatus: "FAILED_ONCHAIN_REFUND_NEEDED",
              errorMessage: terminalError,
              note: "On-chain transfer confirmed; downstream PromptPay payout failed",
            }),
          }).catch(() => {});
        }
        if (terminalError) savePendingRecovery(null);
        throw new Error(
          terminalError || "Settlement confirmation timed out. Check pending order on Home before retrying."
        );
      }

      if (serverOrderId) {
        fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "transition",
            orderId: serverOrderId,
            toStatus: "MERCHANT_SETTLED",
            note: "Gaian PromptPay settlement confirmed",
          }),
        }).catch(() => {});
      }

      savePendingRecovery(null);
      refreshActiveBalances(walletAddress, paymentMode);

      const nowTime = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const recRes = await fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recordRealTestnetPayment",
          record: {
            emoji: params.emoji,
            providerRecipientName: params.recipientDisplay,
            identifierLabel: params.identity.identifierLabel,
            matchKey: params.identity.matchKey,
            rememberEligible: params.identity.rememberEligible,
            rememberIneligibleReason: params.identity.rememberIneligibleReason,
            amountThb: params.amountThb,
            feeUsd: liveQuote.feeUsd,
            amountUsd: liveQuote.settlementAmount,
            networkScope: isLiveProduction ? "mainnet" : "devnet",
            time: `Today, ${nowTime}`,
            ref: orderId,
            onChainTxSig: txHash,
            walletAddress,
          },
        }),
      });
      const recData = (await recRes.json()) as { state?: SessionActivityState };
      if (recData.state) setActivityState(recData.state);

      setReceiptDetailsExpanded(false);
      setCopiedReceipt(false);
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(14);
      }
      setFlow({
        name: "receipt",
        merchant: params.recipientDisplay,
        identifier: params.identity.identifierLabel,
        amountThb: params.amountThb,
        totalUsd: liveQuote.settlementAmount,
        providerFeeUsd: liveQuote.feeUsd,
        networkFeeLabel: params.networkFeeLabel,
        ref: orderId,
        time: formatShortTime(new Date(), locale),
        isTag29: !params.parsed.merchantName && !liveQuote.beneficiaryName,
        isSimulated: false,
        onChainTxSig: txHash,
        gasMethodLabel: resolvedGasMethod,
        kind: "pay",
        rawQr: params.rawQr,
        parsed: params.parsed,
        identity: params.identity,
        emoji: params.emoji,
      });
    } catch (err) {
      const baseMsg = err instanceof Error ? err.message : "Payment failed.";
      setConfirmError(
        swapSucceededThisAttempt
          ? `${baseMsg} Your swapped USDC remains safely in your wallet — we did not auto-retry.`
          : baseMsg
      );
      setFlow({
        name: "review",
        identity: params.identity,
        emoji: params.emoji,
        rawQr: params.rawQr,
        parsed: params.parsed,
        amountThb: params.amountThb,
      });
    } finally {
      submittingRef.current = false;
    }
  }

  const filteredActivity = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cleanRecords.filter((tx) => {
      if (activityCategory === "topup") {
        if (tx.kind !== "topup" && tx.kind !== "deposit") return false;
      } else if (activityCategory !== "all" && tx.kind !== activityCategory) {
        return false;
      }
      if (!q) return true;
      return (
        tx.providerRecipientName.toLowerCase().includes(q) ||
        tx.identifierLabel.toLowerCase().includes(q) ||
        tx.amountThb.toFixed(2).includes(q) ||
        tx.ref.toLowerCase().includes(q) ||
        tx.time.toLowerCase().includes(q) ||
        (tx.onChainTxSig?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [cleanRecords, searchQuery, activityCategory]);

  function openQrPayload(rawQr: string, emoji = "🏪") {
    setQrError(null);
    const parsed = parseThaiPromptPayQr(rawQr);
    if (!parsed.validCrc || !parsed.isThailandThb) {
      setQrError(parsed.errors?.[0] || "Not a valid Thai PromptPay QR code.");
      return;
    }
    const identity = resolveRecipientIdentity({ parsed });
    if (parsed.amountThb && parsed.amountThb > 0) {
      setDetailsExpanded(false);
      setFlow({
        name: "review",
        identity,
        emoji,
        rawQr,
        parsed,
        amountThb: parsed.amountThb,
      });
    } else {
      setNumStr("100");
      setFlow({ name: "amount", identity, emoji, rawQr, parsed });
    }
  }

  function pressNumpad(k: string) {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(6);
    }
    if (k === "del") {
      setNumStr((s) => (s.length <= 1 ? "0" : s.slice(0, -1)));
      return;
    }
    if (k === ".") {
      setNumStr((s) => (s.includes(".") ? s : `${s}.`));
      return;
    }
    setNumStr((s) => {
      if (s === "0") return k;
      if (s.includes(".") && s.split(".")[1].length >= 2) return s;
      if (s.length >= 6) return s;
      return s + k;
    });
  }

  function handleRemoveExternalWallet(id: string) {
    setConnectedWallets((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (next.length === 0) setActiveWalletIdx(0);
      else setActiveWalletIdx((idx) => Math.min(idx, next.length - 1));
      return next;
    });
  }

  const numericThb = Number.parseFloat(numStr) || 0;

  return (
    <MobileAppShell activeConcept="d2">
        {/* ================================================================
            TABS: HOME, ACTIVITY, ACCOUNT (Shared Floating Pill Bottom Nav)
           ================================================================ */}
        {flow.name === "tabs" && (
          <div className="relative flex flex-1 flex-col overflow-hidden bg-[#FAF9F2]">
            {/* HOME TAB */}
            {tab === "home" && (
              <div className="flex-1 overflow-y-auto px-5 pt-5 pb-24 space-y-4">
                {/* Brand Header + Single Distinct Verification Status Pill */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#111111]">
                      bahtflow
                    </h1>
                    <p className="mt-0.5 truncate text-[12px] font-normal leading-[1.4] text-[#6B7280]">
                      {locale === "th"
                        ? "จ่ายพร้อมเพย์ด้วยคริปโต"
                        : "Pay any Thai PromptPay QR."}
                    </p>
                  </div>
                  {(() => {
                    const isVerified =
                      isDevPopulated ||
                      onboardingStatus.kycStatus.toUpperCase() === "APPROVED" ||
                      onboardingStatus.thMarketStatus.toUpperCase() === "APPROVED";
                    return (
                      <div className="relative flex shrink-0 items-center gap-1.5">
                        <div
                          className="mt-1 inline-flex shrink-0 items-center rounded-full bg-white p-0.5 shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-black/5"
                          role="group"
                          aria-label="Wallet mode"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setAppMode("live");
                              setActiveWalletIdx(0);
                            }}
                            className={`min-h-[30px] rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                              appMode === "live"
                                ? "bg-[#111111] text-white"
                                : "text-[#6B7280] hover:text-[#111111]"
                            }`}
                          >
                            {t.modeLive}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAppMode("demo");
                              setActiveWalletIdx(0);
                            }}
                            className={`min-h-[30px] rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                              appMode === "demo"
                                ? "bg-[#111111] text-[#FFDD00]"
                                : "text-[#6B7280] hover:text-[#111111]"
                            }`}
                          >
                            {t.modeDemo}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setOnboardingNotice(null);
                            setOnboardingModalOpen(true);
                          }}
                          className={`mt-1 inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-transform duration-150 ease-out active:scale-[0.96] [-webkit-tap-highlight-color:transparent] ${
                            isVerified
                              ? "bg-white text-[#111111]"
                              : "bg-[#FFDD00] text-[#111111]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isVerified ? "bg-[#10B981]" : "bg-[#111111]"
                            }`}
                          />
                          <span>{isVerified ? t.verified : t.verifyId}</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>

                {/* Wallet Card Stack with Genuine Concave Cutout */}
                <WalletHeroCard
                  activeWallet={activeWallet}
                  inactiveWallet={inactiveWallet}
                  activeCardTheme={activeWalletIdx % 2 === 0 ? "yellow" : "dark"}
                  spendableUsdc={spendableUsdc}
                  otherTokensUsd={otherTokensUsd}
                  fxRate={liveFxRate}
                  fxLoading={fxLoading}
                  fxStale={fxStale}
                  isSwitching={isSwitchingCard}
                  locale={locale}
                  onSwitchWallet={handleSwitchWallet}
                  onAddWallet={() => {
                    setWalletConnectError(null);
                    setAddWalletOpen(true);
                  }}
                  onOpenAssets={() => {
                    if (!activeWallet && !isPreviewActive) {
                      setWalletConnectError(null);
                      setAddWalletOpen(true);
                      return;
                    }
                    setPortfolioSheetOpen(true);
                  }}
                />

                {/* Quick Actions: Payment-First Funding & Conversion (Assets lives in Bottom Nav) */}
                <div className="grid grid-cols-2 gap-4 rounded-[26px] bg-white px-6 py-4 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent">
                  <button
                    type="button"
                    onClick={() => setFlow({ name: "add-funds" })}
                    className="flex flex-col items-center gap-2 transition-transform duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] [-webkit-tap-highlight-color:transparent]"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FAF9F2] text-[#111111]">
                      <ArrowDownLeft className="h-5 w-5 stroke-[1.5]" />
                    </span>
                    <span className="text-xs font-normal text-[#111111]">{t.addFunds}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFlow({ name: "convert" })}
                    className="flex flex-col items-center gap-2 transition-transform duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] [-webkit-tap-highlight-color:transparent]"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FAF9F2] text-[#111111]">
                      <ArrowLeftRight className="h-5 w-5 stroke-[1.5]" />
                    </span>
                    <span className="text-xs font-normal text-[#111111]">{t.convert}</span>
                  </button>
                </div>

                {/* Pending Order Recovery Banner */}
                {activePendingOrder && (
                  <div className="rounded-[24px] bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-[#FFDD00] flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-[#111111]">Pending PromptPay order</p>
                      <p className="truncate text-[11px] text-[#6B7280]">
                        ฿{activePendingOrder.amountThb.toFixed(2)} · {activePendingOrder.recipientName}
                      </p>
                      {recoveryNotice && (
                        <p className="mt-1 text-[11px] text-[#111111]">{recoveryNotice}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {productionEnabled && !activePendingOrder.txHash && (
                        <button
                          type="button"
                          disabled={resumingPay}
                          onClick={resumeAndPayPendingOrder}
                          className="rounded-full bg-[#FFDD00] px-3.5 py-2 text-[11px] font-semibold text-[#111111] disabled:opacity-50"
                        >
                          {resumingPay ? "Preparing…" : "Resume & Pay"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={resumingPending || resumingPay}
                        onClick={resumePendingOrder}
                        className="rounded-full bg-[#111111] px-3.5 py-2 text-[11px] font-medium text-[#FFDD00] disabled:opacity-50"
                      >
                        {resumingPending ? "Checking…" : "Check status"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Recent Activity Card */}
                <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[15px] font-medium tracking-[-0.01em] text-[#111111]">
                      {t.recentActivity}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab("activity")}
                      className="min-h-[32px] px-1 text-xs font-normal text-[#6B7280] transition-colors hover:text-[#111111]"
                    >
                      {t.viewAll}
                    </button>
                  </div>

                  {cleanRecords.length === 0 ? (
                    <div className="py-5 text-center space-y-2.5">
                      <p className="text-xs text-[#6B7280]">
                        {balanceLoading
                          ? locale === "th"
                            ? "กำลังซิงค์รายการ…"
                            : "Syncing wallet activity…"
                          : !activeWallet && !isPreviewActive
                            ? t.connectWalletFirstDesc
                            : t.scanPromptPayDesc}
                      </p>
                      {!balanceLoading && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!activeWallet && !isPreviewActive) {
                              setWalletConnectError(null);
                              setAddWalletOpen(true);
                            } else {
                              setCameraActive(true);
                              setFlow({ name: "scan" });
                            }
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#FAF9F2] px-4 py-2 text-xs font-medium text-[#111111] active:scale-[0.97]"
                        >
                          {!activeWallet && !isPreviewActive ? (
                            <Plus className="h-3.5 w-3.5" />
                          ) : (
                            <QrCode className="h-3.5 w-3.5" />
                          )}
                          {!activeWallet && !isPreviewActive ? t.addWallet : t.scanAPromptPayQr}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-black/6">
                      {cleanRecords.slice(0, 3).map((tx) => (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => {
                            setReceiptDetailsExpanded(false);
                            setCopiedReceipt(false);
                            setFlow({
                              name: "receipt",
                              merchant: tx.providerRecipientName,
                              identifier: tx.identifierLabel,
                              amountThb: tx.amountThb,
                              totalUsd: tx.amountUsd,
                              providerFeeUsd: tx.feeUsd,
                              networkFeeLabel:
                                tx.networkFeeLabel ??
                                (typeof tx.networkFeeUsdc === "number"
                                  ? `${tx.networkFeeUsdc.toFixed(4)} USDC`
                                  : "0.000005 SOL"),
                              gasMethodLabel: tx.gasMethodLabel,
                              ref: tx.ref,
                              time: tx.time,
                              isSimulated: tx.isSimulated ?? tx.networkScope === "demo",
                              onChainTxSig: tx.onChainTxSig,
                              kind: tx.kind,
                              rawQr: tx.rawQr,
                              emoji: tx.emoji,
                              fromTab: "home",
                            });
                          }}
                          className="flex w-full items-center justify-between py-3 text-left transition-transform duration-150 ease-out active:scale-[0.98] [-webkit-tap-highlight-color:transparent]"
                        >
                          <div className="flex min-w-0 items-center gap-3 pr-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] text-base">
                              {tx.emoji}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-[#111111]">
                                {tx.providerRecipientName}
                              </p>
                              <p className="truncate text-[11px] font-normal text-[#6B7280]">{tx.time}</p>
                            </div>
                          </div>
                          <span className="shrink-0 text-sm font-medium tabular-nums text-[#111111]">
                            {tx.kind === "pay" ? `-฿${tx.amountThb.toFixed(2)}` : `+$${tx.amountUsd.toFixed(2)}`}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

          {/* ACTIVITY TAB */}
          {tab === "activity" && (
            <div className="flex-1 overflow-y-auto px-5 pt-5 pb-24 space-y-4">
              <div>
                <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#111111]">
                  {t.navActivity}
                </h1>
                <p className="mt-0.5 text-[13px] font-normal text-[#6B7280]">
                  {locale === "th"
                    ? "ประวัติการจ่ายพร้อมเพย์และเติมเงิน"
                    : "PromptPay payments & deposits"}
                </p>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="w-full rounded-full bg-white py-2.5 pr-10 pl-10 text-base font-normal text-[#111111] shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent outline-none placeholder:text-[#9CA3AF] sm:text-sm"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery("")}
                    className="absolute top-1/2 right-3 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-[#FAF9F2] text-[#6B7280]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                {(
                  [
                    { id: "all", label: t.filterAll },
                    { id: "pay", label: t.filterPayments },
                    { id: "convert", label: t.filterConverts },
                    { id: "topup", label: t.filterTopups },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActivityCategory(cat.id)}
                    className={`min-h-[34px] whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium ${
                      activityCategory === cat.id
                        ? "bg-[#111111] text-white"
                        : "bg-white text-[#6B7280]"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="rounded-[28px] bg-white px-5 py-2 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent divide-y divide-black/6">
                {filteredActivity.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#FAF9F2] text-[#6B7280]">
                      <Clock className="h-5 w-5 stroke-[1.5]" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-[#111111]">
                        {searchQuery.trim() ? t.noMatchingActivity : t.noPaymentsYet}
                      </p>
                      <p className="text-xs text-[#6B7280]">
                        {searchQuery.trim()
                          ? locale === "th"
                            ? "ลองค้นหาด้วยชื่อร้านหรือรหัสอ้างอิงอื่น"
                            : "Try a different merchant name or reference."
                          : locale === "th"
                            ? "ใบเสร็จการจ่ายพร้อมเพย์ของคุณจะแสดงที่นี่"
                            : "Your settled PromptPay receipts will appear here."}
                      </p>
                    </div>
                    {!searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setCameraActive(true);
                          setFlow({ name: "scan" });
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#FFDD00] px-4 py-2 text-xs font-semibold text-[#111111] active:scale-[0.97]"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        {t.navScanPay}
                      </button>
                    )}
                  </div>
                ) : (
                  filteredActivity.map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => {
                        setReceiptDetailsExpanded(false);
                        setCopiedReceipt(false);
                        setFlow({
                          name: "receipt",
                          merchant: tx.providerRecipientName,
                          identifier: tx.identifierLabel,
                          amountThb: tx.amountThb,
                          totalUsd: tx.amountUsd,
                          providerFeeUsd: tx.feeUsd,
                          networkFeeLabel:
                            tx.networkFeeLabel ??
                            (typeof tx.networkFeeUsdc === "number"
                              ? `${tx.networkFeeUsdc.toFixed(4)} USDC`
                              : "0.000005 SOL"),
                          gasMethodLabel: tx.gasMethodLabel,
                          ref: tx.ref,
                          time: tx.time,
                          isSimulated: tx.isSimulated ?? tx.networkScope === "demo",
                          onChainTxSig: tx.onChainTxSig,
                          kind: tx.kind,
                          rawQr: tx.rawQr,
                          emoji: tx.emoji,
                          fromTab: "activity",
                        });
                      }}
                      className="flex w-full items-center justify-between py-3.5 text-left transition-transform duration-150 ease-out active:scale-[0.98] [-webkit-tap-highlight-color:transparent]"
                    >
                      <div className="flex min-w-0 items-center gap-3 pr-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] text-base">
                          {tx.emoji}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#111111]">
                            {tx.providerRecipientName}
                          </p>
                          <p className="truncate text-[11px] font-normal text-[#6B7280]">
                            {tx.time} · {tx.ref}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-sm font-medium tabular-nums text-[#111111]">
                        {tx.kind === "pay" ? `-฿${tx.amountThb.toFixed(2)}` : `+$${tx.amountUsd.toFixed(2)}`}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ACCOUNT, WALLET MANAGEMENT & SETTINGS TAB */}
          {tab === "account" && (
            <div className="flex-1 overflow-y-auto px-5 pt-5 pb-24 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#111111]">
                    {t.navAccount}
                  </h1>
                  <p className="mt-0.5 text-[13px] font-normal text-[#6B7280]">
                    {locale === "th"
                      ? "กระเป๋า การยืนยันตัวตน และการตั้งค่า"
                      : "Wallets, verification & preferences"}
                  </p>
                </div>
                <div
                  className="mt-1 inline-flex shrink-0 items-center rounded-full bg-white p-0.5 shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-black/5"
                  role="group"
                  aria-label="Wallet mode"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setAppMode("live");
                      setActiveWalletIdx(0);
                    }}
                    className={`min-h-[30px] rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                      appMode === "live"
                        ? "bg-[#111111] text-white"
                        : "text-[#6B7280] hover:text-[#111111]"
                    }`}
                  >
                    {t.modeLive}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAppMode("demo");
                      setActiveWalletIdx(0);
                    }}
                    className={`min-h-[30px] rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                      appMode === "demo"
                        ? "bg-[#111111] text-[#FFDD00]"
                        : "text-[#6B7280] hover:text-[#111111]"
                    }`}
                  >
                    {t.modeDemo}
                  </button>
                </div>
              </div>

              {/* Wallet Management Card */}
              <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-medium text-[#111111]">{t.connectedWallets}</h2>
                  {effectiveConnectedWallets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setWalletConnectError(null);
                        setAddWalletOpen(true);
                      }}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#FAF9F2] px-3 py-1 text-xs font-medium text-[#111111] transition-transform duration-150 active:scale-[0.96]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {locale === "th" ? "เพิ่ม" : "Add"}
                    </button>
                  )}
                </div>

                {effectiveConnectedWallets.length === 0 ? (
                  <div className="rounded-2xl bg-[#FAF9F2] p-4 text-center space-y-2">
                    <p className="text-xs text-[#6B7280]">{t.noWalletConnected}</p>
                    <button
                      type="button"
                      onClick={() => setAddWalletOpen(true)}
                      className="rounded-full bg-[#FFDD00] px-4 py-2 text-xs font-semibold text-[#111111]"
                    >
                      {t.addWallet}
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-black/6">
                    {effectiveConnectedWallets.map((w, idx) => {
                      const isActive = idx === activeWalletIdx % effectiveConnectedWallets.length;
                      return (
                        <div key={w.id} className="flex items-center justify-between gap-2 py-2.5">
                          <button
                            type="button"
                            onClick={() => setActiveWalletIdx(idx)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <WalletBrandIcon
                              provider={w.provider}
                              label={w.label}
                              iconUrl={w.iconUrl}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-[#111111]">
                                {w.provider === "coinbase-cdp" ? "Coinbase Email" : w.label}
                              </p>
                              <p className="truncate font-mono text-[11px] text-[#6B7280]">
                                {w.address.slice(0, 6)}…{w.address.slice(-4)}
                              </p>
                            </div>
                          </button>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setActiveWalletIdx(idx)}
                              className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ${
                                isActive ? "bg-[#10B981]/12 text-[#10B981]" : "text-[#6B7280] hover:text-[#111111]"
                              }`}
                            >
                              {isActive ? t.active : t.switchBtn}
                            </button>
                            {!isPreviewActive && w.provider !== "coinbase-cdp" && (
                              <button
                                type="button"
                                aria-label={`Remove ${w.label}`}
                                onClick={() => handleRemoveExternalWallet(w.id)}
                                className="min-h-[30px] shrink-0 whitespace-nowrap rounded-full bg-[#FAF9F2] px-2.5 py-1 text-[11px] font-medium text-[#6B7280] hover:text-rose-600"
                              >
                                {t.disconnectBtn}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeWallet && (
                  <div className="flex items-center justify-between gap-3 border-t border-black/6 pt-3 text-xs">
                    <span className="min-w-0 truncate text-[#6B7280]">
                      {verifiedWallets[activeWallet.address]
                        ? locale === "th"
                          ? "ยืนยันความเป็นเจ้าของแล้ว"
                          : "Ownership verified"
                        : locale === "th"
                          ? "ลายเซ็นยืนยันกระเป๋า"
                          : "Ownership signature"}
                    </span>
                    <button
                      type="button"
                      disabled={verifyingWallet}
                      onClick={handleVerifyWalletOwnership}
                      className="shrink-0 whitespace-nowrap font-medium text-[#111111] underline underline-offset-4"
                    >
                      {verifyingWallet
                        ? locale === "th"
                          ? "กำลังยืนยัน…"
                          : "Verifying…"
                        : verifiedWallets[activeWallet.address]
                          ? locale === "th"
                            ? "ยืนยันอีกครั้ง"
                            : "Re-verify"
                          : locale === "th"
                            ? "ยืนยันกระเป๋า"
                            : "Verify wallet"}
                    </button>
                  </div>
                )}
                {walletVerifyNotice && (
                  <p className="rounded-xl bg-[#FAF9F2] px-3 py-2 text-[11px] text-[#111111]">
                    {walletVerifyNotice}
                  </p>
                )}
              </div>

              {/* Identity, Onboarding & Preferences Card */}
              <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent divide-y divide-black/6 text-xs">
                <div className="flex items-center justify-between pb-3.5">
                  <div className="min-w-0 pr-3">
                    <p className="text-sm font-medium text-[#111111]">{t.identityVerification}</p>
                    <p className="truncate text-[11px] text-[#6B7280]">
                      {isDevPopulated
                        ? locale === "th"
                          ? "บัญชีทดลอง · ยืนยันแล้ว"
                          : "Demo account · Pre-verified"
                        : onboardingStatus.email ??
                          (locale === "th"
                            ? "ยืนยันตัวตนเพื่อใช้งาน PromptPay"
                            : "PromptPay access verification")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOnboardingNotice(null);
                      setOnboardingModalOpen(true);
                    }}
                    className={`min-h-[32px] shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${
                      isDevPopulated ||
                      onboardingStatus.kycStatus.toUpperCase() === "APPROVED" ||
                      onboardingStatus.thMarketStatus.toUpperCase() === "APPROVED"
                        ? "bg-[#10B981]/12 text-[#10B981]"
                        : "bg-[#FFDD00] text-[#111111]"
                    }`}
                  >
                    {isDevPopulated ||
                    onboardingStatus.kycStatus.toUpperCase() === "APPROVED" ||
                    onboardingStatus.thMarketStatus.toUpperCase() === "APPROVED"
                      ? t.verified
                      : t.verifyId}
                  </button>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <div>
                    <p className="text-sm font-medium text-[#111111]">{t.autoConvert}</p>
                    <p className="text-[11px] text-[#6B7280]">{t.autoConvertDesc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-label={t.autoConvert}
                    aria-checked={autoConvertEnabled}
                    onClick={() => setAutoConvertEnabled((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 ${
                      autoConvertEnabled ? "bg-[#111111]" : "bg-[#E5E3D8]"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-150 ${
                        autoConvertEnabled ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-3.5">
                  <div>
                    <p className="text-sm font-medium text-[#111111]">{t.language}</p>
                    <p className="text-[11px] text-[#6B7280]">English / ภาษาไทย</p>
                  </div>
                  <div
                    className="inline-flex shrink-0 items-center rounded-full bg-[#FAF9F2] p-0.5 border border-black/5"
                    role="group"
                    aria-label={t.language}
                  >
                    <button
                      type="button"
                      onClick={() => updateLocale("en")}
                      className={`min-h-[30px] rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                        locale === "en" ? "bg-[#111111] text-white" : "text-[#6B7280]"
                      }`}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLocale("th")}
                      className={`min-h-[30px] rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                        locale === "th" ? "bg-[#111111] text-[#FFDD00]" : "text-[#6B7280]"
                      }`}
                    >
                      ไทย
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ASSETS TAB */}
          {tab === "assets" && (
            <AssetsPortfolioSection
              isTab
              locale={locale}
              spendableUsdc={spendableUsdc}
              solBalance={solBalance}
              discoveredAssets={effectiveBalances?.assets ?? []}
              evmBalances={effectiveEvmBalances}
              initialAssetSymbol={selectedAssetSymbol}
              initialValuation={heldPortfolioValuation}
              onBack={() => {
                setSelectedAssetSymbol(null);
                setTab("home");
              }}
              onOpenAddFunds={() => setFlow({ name: "add-funds" })}
              onOpenConvert={() => setFlow({ name: "convert" })}
              onOpenScanPay={() => {
                setCameraActive(true);
                setFlow({ name: "scan" });
              }}
            />
          )}

          {/* Reference-Style Floating Pill Bottom Navigation (Home | Assets | Scan & Pay | Activity | Account) */}
          <div
            className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4"
            style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
          >
            <nav className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-[#111111] p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.28)]">
              <button
                type="button"
                aria-label={t.navHome}
                onClick={() => {
                  setSelectedAssetSymbol(null);
                  setTab("home");
                }}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium ${
                  tab === "home" ? "bg-white text-[#111111]" : "text-white/75 hover:text-white"
                }`}
              >
                <Home className="h-4 w-4 stroke-[1.75]" />
                {tab === "home" && <span>{t.navHome}</span>}
              </button>

              <button
                type="button"
                aria-label={t.navAssets}
                onClick={() => {
                  setSelectedAssetSymbol(null);
                  setTab("assets");
                }}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium ${
                  tab === "assets" ? "bg-white text-[#111111]" : "text-white/75 hover:text-white"
                }`}
              >
                <Layers className="h-4 w-4 stroke-[1.75]" />
                {tab === "assets" && <span>{t.navAssets}</span>}
              </button>

              <button
                type="button"
                aria-label={t.navScanPay}
                onClick={() => {
                  setCameraActive(true);
                  setFlow({ name: "scan" });
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFDD00] text-[#111111] shadow-sm transition-transform duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFDD00] [-webkit-tap-highlight-color:transparent]"
              >
                <QrCode className="h-4 w-4 stroke-[1.75]" />
              </button>

              <button
                type="button"
                aria-label={t.navActivity}
                onClick={() => setTab("activity")}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium ${
                  tab === "activity" ? "bg-white text-[#111111]" : "text-white/75 hover:text-white"
                }`}
              >
                <Clock className="h-4 w-4 stroke-[1.75]" />
                {tab === "activity" && <span>{t.navActivity}</span>}
              </button>

              <button
                type="button"
                aria-label={t.navAccount}
                onClick={() => setTab("account")}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium ${
                  tab === "account" ? "bg-white text-[#111111]" : "text-white/75 hover:text-white"
                }`}
              >
                <User className="h-4 w-4 stroke-[1.75]" />
                {tab === "account" && <span>{t.navAccount}</span>}
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* ================================================================
          SCAN & PAY (Camera + QR Upload + Paste + Sample QRs)
         ================================================================ */}
      {flow.name === "scan" && (
        <div className="flex flex-1 flex-col justify-between bg-[#141414] text-white">
          <div className="flex items-center justify-between px-5 pt-4">
            <button
              type="button"
              aria-label="Back"
              onClick={() => {
                setCameraActive(false);
                setFlow({ name: "tabs" });
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white transition-transform duration-150 active:scale-[0.96]"
            >
              <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
            </button>
            <span className="text-sm font-medium">{t.scanPromptPayQr}</span>
            <div className="w-10" />
          </div>

          <input
            ref={qrFileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleQrImageUpload(file);
              e.target.value = "";
            }}
          />
          <div id="d2-qr-file-tmp" className="hidden" />

          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <div className="relative flex h-56 w-56 items-center justify-center overflow-hidden rounded-[28px] border border-white/15 bg-white/5">
              {cameraActive ? (
                <>
                  <div id="d2-qr-reader" className="h-full w-full" />
                  <span className="bf-scan-beam pointer-events-none absolute inset-x-4 top-0 h-0.5 rounded-full bg-[#FFDD00] shadow-[0_0_12px_#FFDD00]" />
                </>
              ) : (
                <>
                  <span className="pointer-events-none absolute top-0 left-0 h-8 w-8 rounded-tl-[24px] border-t-[3px] border-l-[3px] border-[#FFDD00]" />
                  <span className="pointer-events-none absolute top-0 right-0 h-8 w-8 rounded-tr-[24px] border-t-[3px] border-r-[3px] border-[#FFDD00]" />
                  <span className="pointer-events-none absolute bottom-0 left-0 h-8 w-8 rounded-bl-[24px] border-b-[3px] border-l-[3px] border-[#FFDD00]" />
                  <span className="pointer-events-none absolute bottom-0 right-0 h-8 w-8 rounded-br-[24px] border-b-[3px] border-r-[3px] border-[#FFDD00]" />
                  <QrCode className="h-10 w-10 text-white/40 stroke-[1.5]" />
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setQrError(null);
                setCameraActive((v) => !v);
              }}
              className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/12 px-4 py-2 text-xs font-medium text-white transition-transform duration-150 active:scale-[0.96]"
            >
              <Camera className="h-3.5 w-3.5" />
              {cameraActive ? t.stopCamera : t.useCamera}
            </button>
          </div>

          <div className="rounded-t-[30px] bg-[#FAF9F2] px-5 pt-5 pb-6 text-[#111111] space-y-3 bf-safe-bottom">
            {qrError && (
              <div className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-normal text-rose-700 space-y-0.5">
                <p>{qrError}</p>
                <p className="text-[11px] text-rose-600/80">{t.cameraTip}</p>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={pasteQr}
                onChange={(e) => setPasteQr(e.target.value)}
                placeholder={t.pastePromptPayQr}
                className="min-w-0 flex-1 rounded-full bg-white px-4 py-3 text-base font-normal text-[#111111] shadow-[0_2px_10px_rgba(0,0,0,0.03)] border border-transparent outline-none sm:text-xs"
              />
              <button
                type="button"
                disabled={!pasteQr.trim()}
                onClick={() => openQrPayload(pasteQr.trim())}
                className="shrink-0 rounded-full bg-[#FFDD00] px-4 py-3 text-xs font-semibold text-[#111111] shadow-[0_4px_14px_rgba(255,221,0,0.28)] transition-transform duration-150 active:scale-[0.96] disabled:bg-[#EFECE0] disabled:text-[#6B7280] disabled:shadow-none"
              >
                {t.continueBtn}
              </button>
            </div>
            <button
              type="button"
              onClick={() => qrFileInputRef.current?.click()}
              className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-full bg-white py-3 text-xs font-medium text-[#111111] shadow-[0_2px_10px_rgba(0,0,0,0.03)] transition-transform duration-150 active:scale-[0.98]"
            >
              <ImagePlus className="h-4 w-4 stroke-[1.75]" />
              <span>{t.uploadQrImage}</span>
            </button>
            {isPreviewActive && (
              <button
                type="button"
                onClick={() => openQrPayload(DEMO_SAMPLE_QR, "🍽️")}
                className="flex w-full items-center justify-center rounded-full bg-[#FAF9F2] py-2 text-[11px] font-medium text-[#6B7280] hover:text-[#111111]"
              >
                {t.trySampleQr}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ================================================================
          AMOUNT ENTRY
         ================================================================ */}
      {flow.name === "amount" && (
        <div className="flex flex-1 flex-col justify-between bg-[#FAF9F2] px-5 pt-4 pb-5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Back"
              onClick={() => {
                setCameraActive(true);
                setFlow({ name: "scan" });
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-transform duration-150 active:scale-[0.96]"
            >
              <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
            </button>
            <div className="min-w-0 px-2 text-center">
              <p className="text-[11px] font-normal text-[#6B7280]">{t.paying}</p>
              <p className="truncate text-xs font-medium text-[#111111]">
                {flow.emoji} {flow.identity.providerRecipientName}
              </p>
            </div>
            <div className="w-10" />
          </div>

          <div className="flex flex-1 flex-col items-center justify-center">
            <p className="text-[48px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[#111111]">
              ฿{numStr}
            </p>
            <p className="mt-2 text-xs font-normal tabular-nums text-[#6B7280]">
              {liveFxRate !== null
                ? `≈ $${(numericThb / liveFxRate).toFixed(2)} USDC`
                : t.exactQuoteNext}
            </p>
            {paymentMode === "production" &&
              productionEnabled &&
              !isPreviewActive &&
              numericThb > 0 &&
              numericThb < dynamicMinThb && (
                <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                  {t.minAmountHint}: ฿{dynamicMinThb}
                </p>
              )}
            {paymentMode === "production" &&
              productionEnabled &&
              !isPreviewActive &&
              maxPilotThb !== null &&
              numericThb > maxPilotThb && (
                <p className="mt-1.5 text-[11px] font-medium text-rose-600">
                  {t.maxAmountHint}: ฿{maxPilotThb}
                </p>
              )}
            <div className="mt-5 flex gap-2">
              {[50, 100, 200, 500].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setNumStr(String(p))}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium tabular-nums transition-transform duration-150 active:scale-[0.96] ${
                    numericThb === p
                      ? "bg-[#111111] text-[#FFDD00]"
                      : "bg-white text-[#111111] shadow-[0_2px_10px_rgba(0,0,0,0.03)]"
                  }`}
                >
                  ฿{p}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-y-1 text-center">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-label={k === "del" ? "Backspace" : k}
                  onClick={() => pressNumpad(k)}
                  className="flex h-12 items-center justify-center rounded-2xl text-2xl font-medium tabular-nums text-[#111111] transition-transform duration-150 active:scale-[0.96] active:bg-black/5"
                >
                  {k === "del" ? <Delete className="h-5 w-5 stroke-[1.75]" /> : k}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={
                !Number.isFinite(numericThb) ||
                numericThb <= 0 ||
                (paymentMode === "production" &&
                  productionEnabled &&
                  !isPreviewActive &&
                  maxPilotThb !== null &&
                  numericThb > maxPilotThb)
              }
              onClick={() => {
                setDetailsExpanded(false);
                setFlow({
                  name: "review",
                  identity: flow.identity,
                  emoji: flow.emoji,
                  rawQr: flow.rawQr,
                  parsed: flow.parsed,
                  amountThb: numericThb,
                });
              }}
              className="w-full rounded-full bg-[#FFDD00] py-4 text-[15px] font-semibold text-[#111111] shadow-[0_8px_22px_rgba(255,221,0,0.35)] transition-transform duration-150 active:scale-[0.96] disabled:opacity-40"
            >
              {!Number.isFinite(numericThb) || numericThb <= 0 ? t.enterAnAmount : t.continueBtn}
            </button>
          </div>
        </div>
      )}

      {/* ================================================================
          REVIEW & CONFIRM — Collapsed by default, wired to live quotes + DFlow
         ================================================================ */}
      {flow.name === "review" && (() => {
        const fxRate = liveQuote?.fxRate ?? liveFxRate ?? FX_THB_PER_USD;
        const baseUsd = liveQuote?.baseUsd ?? Number((flow.amountThb / fxRate).toFixed(4));
        const providerFeeUsd =
          liveQuote?.feeUsd ?? Number(Math.max(0.1, baseUsd * 0.05 + 0.1).toFixed(4));
        const totalUsd =
          liveQuote?.settlementAmount ?? Number((baseUsd + providerFeeUsd).toFixed(4));
        const shortfall = Math.max(0, totalUsd - spendableUsdc);
        const baseEvmUsdc = effectiveEvmBalances.find((b) => b.chain === "base" && b.symbol === "USDC")?.balanceUi ?? 0;
        const bscEvmUsdt = effectiveEvmBalances.find((b) => b.chain === "bsc" && b.symbol === "USDT")?.balanceUi ?? 0;
        const fundingPlan = buildSmartFundingPlan({
          requiredSettlementAmount: totalUsd,
          providerFeeUsd,
          amountThb: flow.amountThb,
          solanaWallet: walletAddress
            ? {
                address: walletAddress,
                solBalance,
                usdcBalance: spendableUsdc,
                usdtBalance: mainnetBalances?.usdt ?? (effectiveBalances?.usdt ?? 0),
                assets: effectiveBalances?.assets ?? [],
              }
            : null,
          evmWallet: activeEvmAddress
            ? {
                address: activeEvmAddress,
                baseUsdcBalance: baseEvmUsdc,
                bscUsdtBalance: bscEvmUsdt,
              }
            : null,
          dflowQuotesByMint: shortfallQuote
            ? { [shortfallQuote.inputMint]: shortfallQuote }
            : undefined,
          preferredRouteId: selectedFundingRouteId,
          autoConvertEnabled,
        });
        const recommendedRoute = fundingPlan.recommendedRoute;
        const availableRoutes = fundingPlan.routes.filter(
          (r) => r.available && r.kind !== "direct-base-usdc" && r.kind !== "direct-bsc-usdt"
        );
        const estSolToConvert = shortfallQuote
          ? shortfallQuote.inputAmountUi
          : Number((shortfall / 58.5).toFixed(4));
        const estSwapOutUsdc = shortfallQuote
          ? shortfallQuote.estimatedUsdc
          : Number((shortfall * 1.008).toFixed(4));
        const {
          gasMethodLabel,
          networkFeeLabel,
          authorizedTotalUsd,
          expectedRemainingSol,
          expectedRemainingUsdc,
        } = deriveRouteExecutionSummary({
          selectedRoute: recommendedRoute,
          baseTotalUsd: totalUsd,
          solBalance,
          spendableUsdc,
          shortfall,
          estSolToConvert,
          estSwapOutUsdc,
          shortfallSwapFeeSol: shortfallQuote ? shortfallQuote.estimatedNetworkFeeSol : 0,
        });
        const recipientDisplay =
          liveQuote?.beneficiaryName ?? flow.identity.providerRecipientName;
        const isLiveMode = (paymentMode === "production" && productionEnabled) || paymentMode === "testnet";
        const quoteSecsLeft = liveQuote
          ? Math.max(0, Math.round((liveQuote.expiresAtMs - quoteNowMs) / 1000))
          : null;
        const exceedsPilotCap =
          paymentMode === "production" &&
          productionEnabled &&
          maxPilotThb !== null &&
          flow.amountThb > maxPilotThb;

        return (
          <div className="flex flex-1 flex-col justify-between bg-[#FAF9F2] px-5 pt-4 pb-5">
            <div className="space-y-4 overflow-y-auto pr-0.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  aria-label="Back"
                  onClick={() =>
                    flow.parsed.amountThb
                      ? setFlow({ name: "scan" })
                      : setFlow({
                          name: "amount",
                          identity: flow.identity,
                          emoji: flow.emoji,
                          rawQr: flow.rawQr,
                          parsed: flow.parsed,
                        })
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-transform duration-150 active:scale-[0.96]"
                >
                  <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
                </button>
                <span className="text-sm font-medium text-[#111111]">{t.reviewConfirm}</span>
                <button
                  type="button"
                  aria-label="Refresh quote"
                  onClick={() =>
                    fetchReviewQuote(
                      flow.rawQr,
                      flow.amountThb,
                      liveQuote?.settlementCurrency ?? "USDC"
                    )
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-transform duration-150 active:scale-[0.96]"
                >
                  <RefreshCw className={`h-4 w-4 stroke-[1.75] ${quoteLoading ? "animate-spin" : ""}`} />
                </button>
              </div>

              {/* Recipient + Amount Hero Card */}
              <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] text-xl">
                    {flow.emoji}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-normal text-[#6B7280]">Paying via PromptPay</p>
                    <p className="truncate text-base font-medium text-[#111111]">
                      {recipientDisplay}
                    </p>
                    {!flow.parsed.merchantName && !liveQuote?.beneficiaryName && (
                      <p className="text-[11px] text-[#6B7280]">
                        Personal PromptPay ID · confirmed on settlement
                      </p>
                    )}
                  </div>
                </div>

                <div className="border-t border-black/6 pt-4">
                  <p className="text-xs font-normal text-[#6B7280]">Recipient gets</p>
                  <p className="mt-0.5 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-[#111111]">
                    ฿{flow.amountThb.toFixed(2)}
                  </p>
                </div>
              </div>

              {/* Collapsed Summary Card */}
              <div className="rounded-[28px] bg-white px-5 py-4 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-normal text-[#6B7280]">Total you authorize</span>
                  <span className="text-lg font-semibold tabular-nums text-[#111111]">
                    {quoteLoading ? "Updating…" : `$${authorizedTotalUsd.toFixed(2)}`}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#FAF9F2] px-3.5 py-2.5 text-xs text-[#4B5563] flex items-center justify-between gap-2">
                  <span className="truncate">
                    Funding:{" "}
                    <span className="font-medium text-[#111111]">
                      {shortfall > 0 && autoConvertEnabled
                        ? `USDC + ${shortfallQuote?.inputSymbol ?? "SOL"} Auto-Convert`
                        : recommendedRoute?.kind === "kora-gasless-solana-usdc"
                          ? "USDC (0-SOL Gasless)"
                          : recommendedRoute?.kind === "direct-solana-usdt" ||
                              recommendedRoute?.kind === "kora-gasless-solana-usdt"
                            ? "Direct USDT"
                            : "Spendable USDC"}
                    </span>
                    {shortfallLoading ? " (quoting…)" : ""}
                    {recommendedRoute ? ` · ${recommendedRoute.estimatedDurationLabel}` : ""}
                  </span>
                  {quoteSecsLeft !== null && (
                    <span className="shrink-0 text-[11px] tabular-nums text-[#6B7280]">
                      {quoteSecsLeft > 0 ? `${quoteSecsLeft}s` : "Expired"}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDetailsExpanded((v) => !v)}
                  className="flex w-full items-center justify-between pt-1 text-xs font-medium text-[#111111]"
                >
                  <span>{detailsExpanded ? "Hide payment breakdown" : "View payment breakdown"}</span>
                  {detailsExpanded ? (
                    <ChevronUp className="h-4 w-4 text-[#6B7280]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#6B7280]" />
                  )}
                </button>

                {detailsExpanded && (
                  <div className="divide-y divide-black/6 border-t border-black/6 pt-2 text-[11px]">
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Exchange rate</span>
                      <span className="font-medium tabular-nums">1 USD = ฿{fxRate.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Converted amount</span>
                      <span className="font-medium tabular-nums">${baseUsd.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Provider &amp; FX fee</span>
                      <span className="font-medium tabular-nums">${providerFeeUsd.toFixed(4)}</span>
                    </div>
                    {shortfall > 0 && (
                      <div className="flex justify-between py-2">
                        <span className="text-[#6B7280]">Auto-convert shortfall</span>
                        <span className="font-medium tabular-nums">
                          {estSolToConvert.toFixed(4)} SOL → ~${estSwapOutUsdc.toFixed(4)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Gas method ({gasMethodLabel})</span>
                      <span className="font-medium tabular-nums">{networkFeeLabel}</span>
                    </div>
                    {recommendedRoute && (
                      <div className="flex justify-between py-2">
                        <span className="text-[#6B7280]">Confirmations &amp; ETA</span>
                        <span className="font-medium tabular-nums">
                          {recommendedRoute.signaturesRequired === 1 ? "1 signature" : "2 signatures (Swap + Pay)"} ·{" "}
                          {recommendedRoute.estimatedDurationLabel}
                        </span>
                      </div>
                    )}
                    {availableRoutes.length > 1 && (
                      <div className="py-2 space-y-1.5">
                        <span className="text-[#6B7280]">{t.fundingRoute}</span>
                        <div className="flex flex-wrap gap-1.5">
                          {availableRoutes.map((rt) => (
                            <button
                              key={rt.id}
                              type="button"
                              onClick={() => setSelectedFundingRouteId(rt.id)}
                              className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                                recommendedRoute?.id === rt.id
                                  ? "bg-[#111111] text-[#FFDD00]"
                                  : "bg-[#FAF9F2] text-[#111111]"
                              }`}
                            >
                              {rt.sourceAssetSymbol}
                              {rt.gasAbstractionMode === "kora-0-sol-spl-gas"
                                ? " (0 SOL)"
                                : rt.kind === "dflow-swap-solana-usdc"
                                  ? " → USDC"
                                  : ""}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Expected remaining</span>
                      <span className="font-medium tabular-nums">
                        ~{expectedRemainingSol.toFixed(4)} SOL · ~${expectedRemainingUsdc.toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {activePendingOrder && paymentMode === "production" && (
                <div className="rounded-2xl bg-white p-4 border border-[#FFDD00] flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#111111]">
                      Existing order pending reconciliation
                    </p>
                    <p className="truncate text-[11px] text-[#6B7280]">
                      ฿{activePendingOrder.amountThb.toFixed(2)} · {activePendingOrder.orderId.slice(0, 12)}…
                    </p>
                    {recoveryNotice && (
                      <p className="mt-1 text-[11px] text-[#111111]">{recoveryNotice}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={resumingPending}
                    onClick={resumePendingOrder}
                    className="shrink-0 rounded-full bg-[#111111] px-3.5 py-2 text-[11px] font-medium text-[#FFDD00]"
                  >
                    {resumingPending ? "Checking…" : "Check status"}
                  </button>
                </div>
              )}

              {(quoteError || confirmError || exceedsPilotCap) && (
                <p className="rounded-2xl bg-rose-50 px-4 py-3 text-xs text-rose-700">
                  {exceedsPilotCap
                    ? `Pilot cap is ฿${maxPilotThb}. Lower the amount to continue.`
                    : confirmError || quoteError}
                </p>
              )}
              {confirmNotice && (
                <p className="rounded-2xl bg-white px-4 py-3 text-xs text-[#111111]">
                  {confirmNotice}
                </p>
              )}
            </div>

            <div className="pt-3 space-y-2 bf-safe-bottom">
              <button
                type="button"
                disabled={
                  quoteLoading ||
                  Boolean(quoteError) ||
                  exceedsPilotCap ||
                  (paymentMode === "production" && !productionEnabled && !isPreviewActive)
                }
                onClick={() => {
                  executePayment({
                    identity: flow.identity,
                    emoji: flow.emoji,
                    rawQr: flow.rawQr,
                    parsed: flow.parsed,
                    amountThb: flow.amountThb,
                    totalUsd: authorizedTotalUsd,
                    providerFeeUsd,
                    recipientDisplay,
                    networkFeeLabel,
                    gasMethodLabel,
                    selectedRoute: recommendedRoute,
                  });
                }}
                className="w-full rounded-full bg-[#FFDD00] py-4 text-[15px] font-semibold text-[#111111] shadow-[0_8px_22px_rgba(255,221,0,0.35)] transition-transform duration-150 active:scale-[0.96] disabled:opacity-50"
              >
                {paymentMode === "production" && !productionEnabled && !isPreviewActive
                  ? t.paymentsUnavailable
                  : isPreviewActive
                    ? `${locale === "th" ? "จ่าย" : "Pay"} ฿${flow.amountThb.toFixed(2)} (${t.modeDemo})`
                    : shortfall > 0 && autoConvertEnabled
                      ? `${locale === "th" ? "แลกและจ่าย" : "Convert & Pay"} ฿${flow.amountThb.toFixed(2)}`
                      : `${locale === "th" ? "จ่าย" : "Pay"} ฿${flow.amountThb.toFixed(2)}`}
              </button>
              <p className="text-center text-[11px] text-[#6B7280]">
                {productionEnabled || isPreviewActive
                  ? t.instantPromptPaySettlement
                  : t.paymentsUnavailable}
              </p>
            </div>
          </div>
        );
      })()}

      {/* ================================================================
          PROCESSING (Real DFlow + Gaian Settlement Progress)
         ================================================================ */}
      {flow.name === "processing" && (
        <div className="flex flex-1 flex-col items-center justify-center bg-[#FAF9F2] px-6 text-center">
          <div className="w-full rounded-[28px] bg-white p-7 shadow-[0_8px_28px_rgba(0,0,0,0.04)] space-y-4">
            <div className="mx-auto h-12 w-12 animate-spin rounded-full border-[3px] border-[#FFDD00] border-t-[#111111]" />
            <div className="space-y-1">
              <p className="text-[28px] font-semibold tabular-nums text-[#111111]">
                ฿{flow.amountThb.toFixed(2)}
              </p>
              <p className="text-sm font-medium text-[#111111]">{flow.displayLabel}</p>
            </div>
            <p className="rounded-2xl bg-[#FAF9F2] px-4 py-3 text-xs text-[#4B5563]">
              {processingStatusText}
            </p>
          </div>
        </div>
      )}

      {/* ================================================================
          PAYMENT SUCCESS / RECEIPT (Vertically centered)
         ================================================================ */}
      {flow.name === "receipt" && (() => {
        const isNonPay = flow.kind === "topup" || flow.kind === "deposit" || flow.kind === "convert";
        const badgeText =
          flow.kind === "convert"
            ? t.convertCompleted
            : flow.kind === "topup" || flow.kind === "deposit"
              ? t.topupCompleted
              : flow.isSimulated
                ? t.simulatedReceiptBadge
                : t.paidPromptPayInstant;
        return (
        <div className="flex flex-1 flex-col justify-between bg-[#FAF9F2] px-5 pt-4 pb-5 bf-safe-bottom">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Back"
              onClick={() => {
                setTab(flow.fromTab ?? "home");
                setFlow({ name: "tabs" });
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-transform duration-150 active:scale-[0.96]"
            >
              <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
            </button>
            <span className="text-sm font-medium text-[#111111]">
              {isNonPay ? badgeText : t.txDetails}
            </span>
            <div className="w-10" />
          </div>

          <div className="flex flex-1 items-center overflow-y-auto py-2">
            <div className="w-full rounded-[28px] bg-white p-6 text-center shadow-[0_8px_28px_rgba(0,0,0,0.04)] border border-transparent space-y-4">
              <AnimatedPaidCheck />
              <div className="space-y-1">
                {flow.isSimulated && !isNonPay ? (
                  <span className="inline-block rounded-full bg-[#FFDD00]/35 px-3 py-1 text-[11px] font-medium text-[#111111]">
                    {badgeText}
                  </span>
                ) : (
                  <span className="inline-block rounded-full bg-[#10B981]/12 px-3 py-1 text-[11px] font-medium text-[#10B981]">
                    {badgeText}
                  </span>
                )}
                <p className="pt-1 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-[#111111]">
                  {isNonPay ? `+$${flow.totalUsd.toFixed(2)}` : `฿${flow.amountThb.toFixed(2)}`}
                </p>
                <p className="text-sm font-medium text-[#111111]">{flow.merchant}</p>
                {flow.isTag29 && !isNonPay && (
                  <p className="text-[11px] text-[#6B7280]">
                    {flow.isSimulated
                      ? "Personal PromptPay ID · preview only"
                      : t.personalPromptPayNote}
                  </p>
                )}
              </div>

              <div className="rounded-2xl bg-[#FAF9F2] px-4 py-3 text-left text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">
                    {flow.isSimulated ? "Simulated total" : t.totalCharged}
                  </span>
                  <span className="font-semibold tabular-nums text-[#111111]">
                    ${flow.totalUsd.toFixed(2)}
                  </span>
                </div>
                <p className="text-[11px] text-[#6B7280]">
                  {t.providerFee}: ${flow.providerFeeUsd.toFixed(2)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setReceiptDetailsExpanded((v) => !v)}
                className="flex w-full items-center justify-between border-t border-black/6 pt-3 text-xs font-medium text-[#111111]"
              >
                <span>{receiptDetailsExpanded ? t.hideTxDetails : t.txDetails}</span>
                {receiptDetailsExpanded ? (
                  <ChevronUp className="h-4 w-4 text-[#6B7280]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#6B7280]" />
                )}
              </button>

              {receiptDetailsExpanded && (
                <div className="divide-y divide-black/6 text-left text-[11px]">
                  <div className="flex justify-between py-2">
                    <span className="text-[#6B7280]">Status</span>
                    <span
                      className={`font-medium ${
                        flow.isSimulated ? "text-[#6B7280]" : "text-[#10B981]"
                      }`}
                    >
                      {flow.isSimulated ? "Simulated (Preview only)" : "Settled on-chain"}
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-[#6B7280]">{t.time}</span>
                    <span className="font-normal">{flow.time}</span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-[#6B7280]">{t.networkGas}</span>
                    <span className="font-medium tabular-nums">{flow.networkFeeLabel}</span>
                  </div>
                  {flow.gasMethodLabel && (
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">{t.gasMethod}</span>
                      <span className="font-medium">{flow.gasMethodLabel}</span>
                    </div>
                  )}
                  <div className="flex justify-between py-2">
                    <span className="text-[#6B7280]">{t.reference}</span>
                    <span className="font-mono font-medium">{flow.ref}</span>
                  </div>
                  {flow.onChainTxSig && (
                    <div className="flex items-center justify-between py-2">
                      <span className="text-[#6B7280]">{t.onChainTx}</span>
                      <a
                        href={`https://solscan.io/tx/${flow.onChainTxSig}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono underline text-[#111111]"
                      >
                        {flow.onChainTxSig.slice(0, 6)}…{flow.onChainTxSig.slice(-6)}
                      </a>
                    </div>
                  )}
                  <div className="flex justify-between py-2">
                    <span className="text-[#6B7280]">ID</span>
                    <span className="font-mono">{flow.identifier}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2 pt-3">
            {flow.rawQr && !isNonPay && (
              <button
                type="button"
                onClick={() => openQrPayload(flow.rawQr!, flow.emoji ?? "🏪")}
                className="w-full rounded-full bg-[#111111] py-3.5 text-sm font-semibold text-[#FFDD00] transition-transform duration-150 active:scale-[0.96]"
              >
                {t.payAgain}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTab(flow.fromTab ?? "home");
                setFlow({ name: "tabs" });
              }}
              className="w-full rounded-full bg-[#FFDD00] py-4 text-[15px] font-semibold text-[#111111] shadow-[0_8px_22px_rgba(255,221,0,0.35)] transition-transform duration-150 active:scale-[0.96]"
            >
              {t.done}
            </button>
            <button
              type="button"
              onClick={async () => {
                const summary = `BahtFlow ${flow.isSimulated ? "Preview" : "Receipt"} · ${
                  isNonPay ? `$${flow.totalUsd.toFixed(2)}` : `฿${flow.amountThb.toFixed(2)} THB ($${flow.totalUsd.toFixed(4)})`
                } · ${flow.merchant} · Ref ${flow.ref} · ${flow.time}`;
                if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
                  try {
                    await navigator.share({ title: "BahtFlow Receipt", text: summary });
                    return;
                  } catch {
                    // Fall back to clipboard if user cancels or share fails
                  }
                }
                navigator.clipboard?.writeText(summary).catch(() => {});
                setCopiedReceipt(true);
                window.setTimeout(() => setCopiedReceipt(false), 2200);
              }}
              className="flex w-full min-h-[38px] items-center justify-center gap-1.5 py-2 text-xs font-medium text-[#6B7280] hover:text-[#111111]"
            >
              <Share2 className="h-3.5 w-3.5" />
              {copiedReceipt ? t.receiptCopied : t.shareReceipt}
            </button>
          </div>
        </div>
        );
      })()}

      {/* ================================================================
          ADD FUNDS (Deposit USDC + Refresh Balance; Card/Bank Unavailable)
         ================================================================ */}
      {flow.name === "add-funds" && (
        <div className="flex flex-1 flex-col justify-between bg-[#FAF9F2] px-5 pt-4 pb-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Back"
                onClick={() => setFlow({ name: "tabs" })}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] active:scale-[0.96]"
              >
                <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
              </button>
              <span className="text-sm font-semibold text-[#111111]">Add funds</span>
              <button
                type="button"
                aria-label="Refresh balance"
                onClick={() => walletAddress && refreshActiveBalances(walletAddress, paymentMode)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] active:scale-[0.96]"
              >
                <RefreshCw className={`h-4 w-4 stroke-[1.75] ${balanceLoading ? "animate-spin" : ""}`} />
              </button>
            </div>

            {(() => {
              const displaySolAddr = isDevPopulated ? (walletAddress ?? DEMO_WALLET_SOL_PRIMARY) : walletAddress;
              const activeDepositAddr =
                receiveNetwork === "solana" ? displaySolAddr : activeEvmAddress;
              const depositAssetLabel =
                receiveNetwork === "solana"
                  ? "Solana · USDC / USDT / SOL"
                  : receiveNetwork === "base"
                    ? "Base · USDC"
                    : "BNB Chain · USDT";

              return (
                <div className="rounded-[28px] bg-white p-5 text-center shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-4">
                  <div className="flex items-center justify-center gap-1.5">
                    {(
                      [
                        { id: "solana", label: "Solana" },
                        ...(activeEvmAddress
                          ? [
                              { id: "base" as const, label: "Base" },
                              { id: "bsc" as const, label: "BNB Chain" },
                            ]
                          : []),
                      ] as const
                    ).map((net) => (
                      <button
                        key={net.id}
                        type="button"
                        onClick={() => setReceiveNetwork(net.id)}
                        className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-medium ${
                          receiveNetwork === net.id
                            ? "bg-[#FFDD00] text-[#111111]"
                            : "bg-[#FAF9F2] text-[#6B7280] hover:text-[#111111]"
                        }`}
                      >
                        {net.label}
                      </button>
                    ))}
                  </div>

                  <p className="text-[11px] font-medium text-[#6B7280]">{depositAssetLabel}</p>

                  {receiveQrDataUrl && activeDepositAddr && (
                    <img
                      src={receiveQrDataUrl}
                      alt={`${receiveNetwork} Receive QR`}
                      className="mx-auto h-40 w-40 rounded-2xl outline outline-1 -outline-offset-1 outline-black/10"
                    />
                  )}

                  <div className="space-y-1">
                    <p className="font-mono text-xs font-medium text-[#111111]">
                      {activeDepositAddr
                        ? `${activeDepositAddr.slice(0, 6)}…${activeDepositAddr.slice(-4)}`
                        : "Connect a wallet to deposit"}
                    </p>
                    <p className="text-[10px] text-[#6B7280]">
                      {receiveNetwork === "solana"
                        ? "Only send Solana assets to this address."
                        : receiveNetwork === "base"
                          ? "Only send Base network assets to this address."
                          : "Only send BNB Smart Chain assets to this address."}
                    </p>
                  </div>

                  {activeDepositAddr && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeDepositAddr).catch(() => {});
                        setCopiedAddr(true);
                        setTimeout(() => setCopiedAddr(false), 1800);
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#111111] py-3.5 text-xs font-medium text-[#FFDD00] transition-transform duration-150 active:scale-[0.96]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedAddr ? "Address copied" : "Copy address"}
                    </button>
                  )}
                </div>
              );
            })()}

            <CardTopUpSection walletAddress={walletAddress} locale={locale} />
          </div>

          <button
            type="button"
            onClick={() => setFlow({ name: "tabs" })}
            className="w-full rounded-full bg-white py-3.5 text-sm font-medium text-[#111111] shadow-[0_2px_10px_rgba(0,0,0,0.04)]"
          >
            Back to Home
          </button>
        </div>
      )}

      {/* ================================================================
          CONVERT (Live DFlow SOL -> Spendable USDC Swap / Dry-Run)
         ================================================================ */}
      {flow.name === "convert" && (
        <div className="flex flex-1 flex-col justify-between bg-[#FAF9F2] px-5 pt-4 pb-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Back"
                onClick={() => setFlow({ name: "tabs" })}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-transform duration-150 active:scale-[0.96]"
              >
                <ArrowLeft className="h-4 w-4 stroke-[1.75]" />
              </button>
              <span className="text-sm font-medium text-[#111111]">{t.convert}</span>
              <div className="w-10" />
            </div>

            <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-4">
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="text-xs text-[#6B7280]">{t.solToUsdc}</p>
                  <p className="mt-1 text-[28px] font-semibold tabular-nums text-[#111111]">
                    {manualConvertLoading
                      ? t.quoting
                      : manualConvertQuote
                        ? `~$${manualConvertQuote.estimatedUsdc.toFixed(2)}`
                        : "—"}
                  </p>
                </div>
                <span className="text-xs text-[#6B7280] tabular-nums">
                  Bal: {solBalance.toFixed(4)} SOL
                </span>
              </div>

              <div className="flex gap-2">
                {[0.01, 0.02, 0.05].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setManualConvertNotice(null);
                      setConvertSolAmount(amt);
                    }}
                    className={`min-h-[34px] whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium tabular-nums transition-transform duration-150 active:scale-[0.96] ${
                      convertSolAmount === amt
                        ? "bg-[#111111] text-[#FFDD00]"
                        : "bg-[#FAF9F2] text-[#111111]"
                    }`}
                  >
                    {amt} SOL
                  </button>
                ))}
                {solBalance > 0.01 && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualConvertNotice(null);
                      setConvertSolAmount(Math.max(0.01, Number((solBalance - 0.005).toFixed(4))));
                    }}
                    className="min-h-[34px] rounded-full bg-[#FAF9F2] px-3.5 py-1.5 text-xs font-medium text-[#111111] active:scale-[0.96]"
                  >
                    Max
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#FAF9F2] px-3.5 py-2">
                <span className="text-[11px] text-[#6B7280]">
                  {locale === "th" ? "จำนวน SOL" : "Custom SOL"}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.001"
                  aria-label="Custom SOL amount"
                  value={convertSolAmount || ""}
                  onChange={(e) => {
                    setManualConvertNotice(null);
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 0) setConvertSolAmount(v);
                  }}
                  className="w-24 bg-transparent text-right text-base font-semibold tabular-nums text-[#111111] outline-none sm:text-xs"
                />
              </div>

              <div className="flex items-center justify-between rounded-2xl bg-[#FAF9F2] px-3.5 py-2.5 text-[11px] text-[#6B7280]">
                <span>Estimated fee &amp; slippage</span>
                <span className="font-medium tabular-nums text-[#111111]">
                  ≤ 0.50% · ~$0.001 SOL
                </span>
              </div>

              {manualConvertError && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                  {manualConvertError}
                </p>
              )}
              {manualConvertNotice && (
                <p className="rounded-xl bg-[#FAF9F2] px-3 py-2 text-[11px] text-[#111111]">
                  {manualConvertNotice}
                </p>
              )}

              <div className="rounded-2xl bg-[#FAF9F2] p-3.5 text-xs text-[#4B5563] leading-relaxed">
                Auto-Convert is {autoConvertEnabled ? "active" : "off"} — it converts only the exact shortfall when you pay a PromptPay QR.
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              disabled={!manualConvertQuote || manualConvertLoading || manualConvertSubmitting}
              onClick={executeManualConvert}
              className="w-full rounded-full bg-[#FFDD00] py-3.5 text-[15px] font-semibold text-[#111111] shadow-[0_6px_18px_rgba(255,221,0,0.35)] transition-transform duration-150 active:scale-[0.96] disabled:opacity-50"
            >
              {manualConvertSubmitting
                ? "Processing…"
                : paymentMode === "production" && productionEnabled
                  ? `Convert ${convertSolAmount} SOL to USDC`
                  : `Simulate Convert (${convertSolAmount} SOL)`}
            </button>
            <p className="text-center text-[11px] text-[#6B7280]">
              {productionEnabled
                ? "Converts automatically at checkout"
                : "Quote preview only · Payments temporarily unavailable"}
            </p>
          </div>
        </div>
      )}

      {/* ================================================================
          ASSETS (Spendable USDC vs Other Assets)
         ================================================================ */}
      {flow.name === "assets" && (
        <AssetsPortfolioSection
          spendableUsdc={spendableUsdc}
          solBalance={solBalance}
          discoveredAssets={effectiveBalances?.assets ?? []}
          evmBalances={effectiveEvmBalances}
          initialAssetSymbol={flow.assetSymbol ?? null}
          onBack={() => setFlow({ name: "tabs" })}
          onOpenAddFunds={() => setFlow({ name: "add-funds" })}
          onOpenConvert={() => {
            setFlow({ name: "convert" });
          }}
          onOpenScanPay={() => setFlow({ name: "scan" })}
        />
      )}

      {/* ================================================================
          PORTFOLIO BOTTOM SHEET (Triggered by tapping Home Wallet Card)
         ================================================================ */}
      {portfolioSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 backdrop-blur-[2px] sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Your portfolio"
          onClick={() => setPortfolioSheetOpen(false)}
        >
          <div
            className="w-full max-w-[360px] rounded-[28px] bg-[#FAF9F2] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">Your portfolio</h2>
                <p className="text-[11px] text-[#6B7280]">
                  Portfolio values ·{" "}
                  <a
                    href="https://www.coingecko.com/en/api"
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-[#111111]"
                  >
                    Powered by CoinGecko API
                  </a>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPortfolioSheetOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#111111] shadow-sm"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-[22px] bg-white p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-[#6B7280]">Total portfolio</p>
                <p className="mt-0.5 text-2xl font-semibold tabular-nums text-[#111111]">
                  ${(heldPortfolioTotalUsd ?? spendableUsdc + otherTokensUsd).toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </p>
                {heldPortfolioTotalThb !== null && (
                  <p className="text-[11px] tabular-nums text-[#6B7280]">
                    ≈ ฿{heldPortfolioTotalThb.toLocaleString("en-US", { maximumFractionDigits: 0 })} THB
                  </p>
                )}
              </div>
              <div className="rounded-2xl bg-[#FFDD00]/25 px-3 py-2 text-right">
                <p className="text-[10px] font-medium text-[#111111]/70">Spendable</p>
                <p className="text-sm font-semibold tabular-nums text-[#111111]">
                  ${spendableUsdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            {heldPortfolioAssets.length > 0 ? (
              <div className="rounded-[22px] bg-white px-4 py-2 divide-y divide-black/6">
                {heldPortfolioAssets.slice(0, 4).map((a) => (
                  <button
                    key={`${a.chain}:${a.addressOrMint}`}
                    type="button"
                    onClick={() => {
                      setPortfolioSheetOpen(false);
                      setSelectedAssetSymbol(a.symbol);
                      setTab("assets");
                    }}
                    className="flex w-full items-center justify-between py-2.5 text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {a.logoUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={a.logoUrl}
                          alt={a.symbol}
                          className="h-6 w-6 rounded-full object-contain"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#111111]">{a.name}</p>
                        <p className="text-[11px] tabular-nums text-[#6B7280]">
                          {a.balanceUi.toLocaleString("en-US", {
                            minimumFractionDigits: a.balanceUi < 1 ? 2 : 0,
                            maximumFractionDigits: a.balanceUi < 1 ? 4 : 2,
                          })}{" "}
                          {a.symbol}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-[#111111]">
                      {a.usdValue !== null ? `$${a.usdValue.toFixed(2)}` : "—"}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-[22px] bg-white p-4 text-center text-xs text-[#6B7280]">
                No held tokens yet. Add USDC or SOL to pay PromptPay QRs.
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setPortfolioSheetOpen(false);
                setSelectedAssetSymbol(null);
                setTab("assets");
              }}
              className="w-full rounded-full bg-[#FFDD00] py-3 text-xs font-semibold text-[#111111] shadow-sm active:scale-[0.98]"
            >
              Open Assets tab
            </button>
          </div>
        </div>
      )}

      {/* ================================================================
          ADD WALLET SHEET (Real Wallet Connection Flow)
         ================================================================ */}
      {addWalletOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 backdrop-blur-[2px] sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Add wallet"
          onClick={() => setAddWalletOpen(false)}
        >
          <div
            className="w-full max-w-[360px] rounded-[28px] bg-[#FAF9F2] p-5 shadow-2xl space-y-4 overscroll-contain"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111111]">{t.addWallet}</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setAddWalletOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#111111] shadow-sm"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {(() => {
                const installedWallets = discoveredWallets.filter((w) => !w.isMobileAdapter);
                const mobileWallets = discoveredWallets.filter((w) => w.isMobileAdapter);
                return (
                  <>
                    {installedWallets.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#6B7280]">
                          Available wallets
                        </p>
                        <div className="divide-y divide-black/6 rounded-[22px] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent overflow-hidden">
                          {installedWallets.map((w) => (
                            <button
                              key={w.slug}
                              type="button"
                              disabled={connectingProvider === w.slug}
                              onClick={() => handleConnectDiscoveredWallet(w)}
                              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FAF9F2]/60 active:scale-[0.99] disabled:opacity-50"
                            >
                              <span className="flex min-w-0 flex-1 items-center gap-3">
                                <WalletBrandIcon
                                  provider={w.slug}
                                  label={w.name}
                                  iconUrl={w.iconUrl}
                                />
                                <span className="truncate text-sm font-medium text-[#111111]">
                                  {w.name}
                                </span>
                              </span>
                              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FAF9F2] px-3 py-1 text-xs font-medium text-[#111111]">
                                {connectingProvider === w.slug ? "Connecting…" : "Connect"}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {mobileWallets.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#6B7280]">
                          Mobile &amp; Hardware
                        </p>
                        <div className="divide-y divide-black/6 rounded-[22px] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent overflow-hidden">
                          {mobileWallets.map((w) => (
                            <button
                              key={w.slug}
                              type="button"
                              disabled={connectingProvider === w.slug}
                              onClick={() => handleConnectDiscoveredWallet(w)}
                              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FAF9F2]/60 active:scale-[0.99] disabled:opacity-50"
                            >
                              <span className="flex min-w-0 flex-1 items-center gap-3">
                                <WalletBrandIcon
                                  provider={w.slug}
                                  label={w.name}
                                  iconUrl={w.iconUrl}
                                />
                                <span className="truncate text-sm font-medium text-[#111111]">
                                  {w.name}
                                </span>
                              </span>
                              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FAF9F2] px-3 py-1 text-xs font-medium text-[#111111]">
                                {connectingProvider === w.slug ? "Connecting…" : "Connect"}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {(cdp.cdpConfigured || cdp.isSignedIn) && (
                <div className="flex items-center gap-3 py-1">
                  <div className="h-px flex-1 bg-black/8" />
                  <span className="text-[11px] font-normal text-[#6B7280]">or</span>
                  <div className="h-px flex-1 bg-black/8" />
                </div>
              )}

              {cdp.cdpConfigured && !cdp.isSignedIn && (
                <div className="space-y-2.5">
                  <CdpEmailTrigger>
                    <button
                      type="button"
                      className="w-full rounded-full bg-[#FFDD00] px-4 py-3.5 text-sm font-semibold text-[#111111] shadow-[0_6px_18px_rgba(255,221,0,0.28)] transition-transform duration-150 ease-out active:scale-[0.96] [-webkit-tap-highlight-color:transparent]"
                    >
                      Create wallet with email
                    </button>
                  </CdpEmailTrigger>

                  <div className="text-center">
                    <CdpEmailTrigger>
                      <button
                        type="button"
                        className="text-xs font-normal text-[#6B7280] transition-colors hover:text-[#111111]"
                      >
                        Already have an email wallet?{" "}
                        <span className="font-medium text-[#111111] underline underline-offset-4">
                          Sign in
                        </span>
                      </button>
                    </CdpEmailTrigger>
                  </div>

                  <p className="text-center text-[11px] text-[#6B7280]">
                    Secured by Coinbase · Email verification only
                  </p>
                </div>
              )}

              {cdp.isSignedIn && cdp.cdpSolanaAddress && (
                <div className="flex items-center justify-between gap-2.5 rounded-[22px] bg-white px-3.5 py-3 text-xs text-[#111111] shadow-[0_4px_20px_rgba(0,0,0,0.035)]">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <WalletBrandIcon provider="coinbase-cdp" label="Coinbase Email" size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-[#111111]">Coinbase Email</p>
                      <p className="truncate font-mono text-[11px] text-[#6B7280]">
                        {cdp.cdpSolanaAddress.slice(0, 6)}…{cdp.cdpSolanaAddress.slice(-4)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-[#10B981]">
                      <Check className="h-3.5 w-3.5" /> Connected
                    </span>
                    <button
                      type="button"
                      disabled={signingOutCdp}
                      onClick={handleCdpSignOut}
                      className="shrink-0 whitespace-nowrap rounded-full bg-[#FAF9F2] px-2.5 py-1 text-[11px] font-medium text-[#111111] transition-colors hover:bg-black/5 disabled:opacity-50"
                    >
                      {signingOutCdp ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {walletConnectError && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{walletConnectError}</p>
            )}
          </div>
        </div>
      )}

      {/* ================================================================
          ONBOARDING & AUTHENTICATION MODAL
         ================================================================ */}
      {onboardingModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 backdrop-blur-[2px] sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Identity and onboarding"
          onClick={() => setOnboardingModalOpen(false)}
        >
          <div
            className="w-full max-w-[360px] rounded-[28px] bg-[#FAF9F2] p-5 shadow-2xl space-y-4 overscroll-contain"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111111]">PromptPay Verification</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOnboardingModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#111111] shadow-sm"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-white p-4 text-xs space-y-2 shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">KYC status</span>
                <span className="font-medium text-[#111111] capitalize">{onboardingStatus.kycStatus}</span>
              </div>
              {onboardingStatus.email && (
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Account email</span>
                  <span className="font-medium text-[#111111]">{onboardingStatus.email}</span>
                </div>
              )}
            </div>

            {!(
              onboardingStatus.kycStatus.toUpperCase() === "APPROVED" ||
              onboardingStatus.thMarketStatus.toUpperCase() === "APPROVED"
            ) && (
              <div className="space-y-2.5">
                {!onboardingStatus.gaianUserReady && (
                  <input
                    type="email"
                    value={onboardingEmailInput}
                    onChange={(e) => setOnboardingEmailInput(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-full bg-white px-4 py-2.5 text-base text-[#111111] shadow-[0_2px_10px_rgba(0,0,0,0.03)] outline-none sm:text-xs"
                  />
                )}
                <button
                  type="button"
                  onClick={async () => {
                    setOnboardingNotice(null);
                    try {
                      const res = await fetch("/api/gaian/onboarding", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "ensureUserAndKycLink",
                          walletAddress: walletAddress || undefined,
                          email: onboardingEmailInput.trim() || undefined,
                        }),
                      });
                      const data = (await res.json()) as {
                        kycStatus?: string;
                        kycUrl?: string;
                        error?: string;
                      };
                      if (!res.ok) throw new Error(data.error || "Onboarding request failed.");
                      if (data.kycUrl) setOnboardingKycUrl(data.kycUrl);
                      await refreshIdentityStatus();
                      setOnboardingNotice(
                        data.kycUrl
                          ? "Verification link ready. Complete identity check below, then refresh."
                          : `Verification status: ${data.kycStatus ?? "updated"}`
                      );
                    } catch (err) {
                      setOnboardingNotice(err instanceof Error ? err.message : "Could not check status.");
                    }
                  }}
                  className="w-full rounded-full bg-[#FFDD00] py-3 text-xs font-semibold text-[#111111]"
                >
                  {onboardingStatus.gaianUserReady
                    ? "Get verification link / Refresh status"
                    : "Start PromptPay verification"}
                </button>
                {onboardingKycUrl && (
                  <a
                    href={onboardingKycUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full rounded-full bg-[#111111] py-3 text-center text-xs font-semibold text-[#FFDD00]"
                  >
                    Continue Identity Verification →
                  </a>
                )}
              </div>
            )}

            {onboardingNotice && (
              <p className="rounded-xl bg-white px-3 py-2 text-xs text-[#111111]">{onboardingNotice}</p>
            )}
          </div>
        </div>
      )}
    </MobileAppShell>
  );
}
