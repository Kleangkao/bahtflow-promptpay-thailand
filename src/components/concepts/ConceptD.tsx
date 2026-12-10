"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Camera,
  Copy,
  Delete,
  ExternalLink,
  Flashlight,
  Home,
  ImagePlus,
  KeyRound,
  List,
  Lock,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  User,
  Wallet,
  X,
} from "lucide-react";
import { parseThaiPromptPayQr, type ParsedPromptPayQr } from "@/lib/promptpay";
import {
  matchRememberedNickname,
  resolveRecipientIdentity,
  type RecipientIdentity,
} from "@/lib/recipient-identity";
import type {
  ImmutablePaymentRecord,
  PrivateAnnotations,
  SessionActivityState,
} from "@/lib/activity-store";
import type { WalletAdapter, WalletProviderId } from "@/lib/wallet/types";
import {
  CdpEmbeddedWalletAdapter,
  CDP_EMBEDDED_META,
  ExternalSolanaWalletAdapter,
  LocalDevnetWalletAdapter,
  buildDryRunSignTestTxBase64,
} from "@/lib/wallet/solana-adapters";
import {
  CdpEmbeddedAuthButton,
  useBahtFlowCdp,
} from "@/components/wallet/CdpWalletProvider";
import {
  DFLOW_CONVERTIBLE_ASSETS,
  DFLOW_TOKENS,
  DEFAULT_AUTO_CONVERT_CONFIG,
  executeSafeDFlowConversion,
  fetchMainnetBalances,
  requestDFlowQuote,
  requestShortfallDFlowQuote,
  type AutoConvertConfig,
  type DFlowConvertibleSymbol,
  type DFlowQuote,
  type MainnetWalletBalances,
} from "@/lib/dflow/swap-engine";
import {
  AnimatedPaidCheck,
  FX_THB_PER_USD,
  MobileAppShell,
  getSampleQrs,
  useAnimatedNumber,
  type SampleQrOption,
} from "./shared";

type Tab = "home" | "activity";

type Flow =
  | { name: "tabs" }
  | { name: "scan" }
  | {
      name: "amount";
      identity: RecipientIdentity;
      emoji: string;
      rawQr: string;
      parsed: ParsedPromptPayQr;
    }
  | {
      name: "confirm";
      identity: RecipientIdentity;
      emoji: string;
      rawQr: string;
      parsed: ParsedPromptPayQr;
      amountThb: number;
    }
  | { name: "processing"; displayLabel: string; amountThb: number; totalUsd: number }
  | { name: "receipt"; txId: string; fromPayment?: boolean; returnTo?: "home" | "activity" }
  | { name: "add_money" }
  | { name: "receive_crypto"; step: "asset" | "network" | "address" }
  | { name: "manage_funds" }
  | { name: "convert" };

const PRESET_THB = [50, 100, 200, 500];
const SERVICE_FEE_RATE = 0.015;
const SOLANA_DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const PENDING_ORDER_STORAGE_KEY = "bahtflow_pending_devnet_order_v1";
const PAYMENT_MODE_STORAGE_KEY = "bahtflow_payment_mode_v1";
const AUTO_CONVERT_STORAGE_KEY = "bahtflow_auto_convert_v1";
const WALLET_PROVIDER_STORAGE_KEY = "bahtflow_wallet_provider_v1";

type PaymentMode = "demo" | "devnet" | "production";

interface ProductionReadiness {
  productionEnabled: boolean;
  gaianProdConfigured: boolean;
  maxPilotThb: number;
  blockers: string[];
}

interface LiveGaianQuote {
  quoteId: string;
  quoteToken: string;
  settlementAmount: number;
  settlementBaseUsd?: number;
  settlementCurrency: string;
  fxRate: number;
  feeUsd: number;
  beneficiaryName?: string | null;
  expiresAtMs: number;
}

interface PendingDevnetOrder {
  orderId: string;
  orderToken: string;
  txHash?: string;
  amountThb: number;
  recipientName: string;
  createdAt: string;
}

export function ConceptD() {
  const samples = useMemo(() => getSampleQrs(), []);
  const [tab, setTab] = useState<Tab>("home");
  const [flow, setFlow] = useState<Flow>({ name: "tabs" });

  // Server-persisted, session-isolated state
  const [balanceUsd, setBalanceUsd] = useState(94.5);
  const animatedBal = useAnimatedNumber(balanceUsd);
  const [records, setRecords] = useState<ImmutablePaymentRecord[]>([]);
  const [annotations, setAnnotations] = useState<PrivateAnnotations>({
    notesByTxId: {},
    nicknamesByTxId: {},
    rememberedRules: {},
  });

  // Wallet Connectivity & Devnet balances (separate from simulated balance)
  const cdp = useBahtFlowCdp();
  const localAdapterRef = useRef<LocalDevnetWalletAdapter | null>(null);
  const activeAdapterRef = useRef<WalletAdapter | null>(null);
  const manualWalletOverrideRef = useRef<boolean>(false);
  const prevCdpSignedInRef = useRef<boolean>(false);
  const [walletProvider, setWalletProvider] = useState<WalletProviderId>("devnet-local");
  const [sessionReady, setSessionReady] = useState(false);
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletSignTestStatus, setWalletSignTestStatus] = useState<string | null>(null);
  const [walletSignTestBusy, setWalletSignTestBusy] = useState(false);
  const [verifiedExternalAddress, setVerifiedExternalAddress] = useState<string | null>(null);
  const [verifyWalletBusy, setVerifyWalletBusy] = useState(false);
  const [dflowTier, setDflowTier] = useState<"production-key" | "dev-public" | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("demo");
  const [productionReadiness, setProductionReadiness] = useState<ProductionReadiness>({
    productionEnabled: false,
    gaianProdConfigured: false,
    maxPilotThb: 1000,
    blockers: ["PRODUCTION_PAYMENTS_ENABLED is not set to 'true'."],
  });

  const [spendableDevnetUsdc, setSpendableDevnetUsdc] = useState<number>(0);
  const [devnetSol, setDevnetSol] = useState<number>(0);
  const [solUsdPrice, setSolUsdPrice] = useState<number | null>(null);
  const [solanaPayQrDataUrl, setSolanaPayQrDataUrl] = useState<string | null>(null);
  const [checkingDeposit, setCheckingDeposit] = useState(false);
  const [depositNotice, setDepositNotice] = useState<string | null>(null);

  // Real Gaian Devnet quote + interrupted order recovery
  const [liveQuote, setLiveQuote] = useState<LiveGaianQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteNowMs, setQuoteNowMs] = useState(() => Date.now());
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmNotice, setConfirmNotice] = useState<string | null>(null);
  const [processingStatusText, setProcessingStatusText] = useState<string>(
    "Confirming PromptPay settlement. Please wait — do not go back or resubmit."
  );
  const [pendingRecoveryOrder, setPendingRecoveryOrder] = useState<PendingDevnetOrder | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  // Shared DFlow Swap Engine state (Manual Convert + Auto Convert; Mainnet read-only/safe simulation)
  const [mainnetBalances, setMainnetBalances] = useState<MainnetWalletBalances | null>(null);
  const [autoConvert, setAutoConvert] = useState<AutoConvertConfig>(DEFAULT_AUTO_CONVERT_CONFIG);
  const [convertAsset, setConvertAsset] = useState<DFlowConvertibleSymbol>("SOL");
  const [convertMint, setConvertMint] = useState<string>(DFLOW_TOKENS.SOL.mint);
  const [convertDecimals, setConvertDecimals] = useState<number>(9);
  const [convertAmountStr, setConvertAmountStr] = useState("0.1");
  const [convertQuote, setConvertQuote] = useState<DFlowQuote | null>(null);
  const [convertLoading, setConvertLoading] = useState(false);
  const [convertSimulating, setConvertSimulating] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [convertNotice, setConvertNotice] = useState<string | null>(null);
  const [autoConvertQuote, setAutoConvertQuote] = useState<DFlowQuote | null>(null);
  const [autoConvertLoading, setAutoConvertLoading] = useState(false);
  const [autoConvertError, setAutoConvertError] = useState<string | null>(null);

  // Progressive disclosure toggles (keeps consumer UI uncluttered)
  const [showPaymentDetails, setShowPaymentDetails] = useState(false);
  const [showWalletOptions, setShowWalletOptions] = useState(false);
  const [showDevTools, setShowDevTools] = useState(false);
  const [showConvertAdvanced, setShowConvertAdvanced] = useState(false);

  // Hosted Identity Verification (Gaian Production KYC status)
  const [kycState, setKycState] = useState<{
    prodKeysConfigured: boolean;
    kycStatus: string;
    thMarketStatus: string;
    rejectReason?: string | null;
    loading: boolean;
    error?: string | null;
  }>({
    prodKeysConfigured: false,
    kycStatus: "NOT_STARTED",
    thMarketStatus: "NOT_STARTED",
    loading: false,
  });

  // Activity search
  const [searchQuery, setSearchQuery] = useState("");

  // Scan screen state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [flashOn, setFlashOn] = useState(false);
  const [showQrPaste, setShowQrPaste] = useState(false);
  const [manualQrText, setManualQrText] = useState("");
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Amount Entry (Concept B numpad)
  const [numStr, setNumStr] = useState("120");
  const numericThb = Number.parseFloat(numStr) || 0;

  // Idempotency lock
  const submittingRef = useRef(false);

  // Add Money state
  const [addUsd, setAddUsd] = useState(50);
  const [addMethod, setAddMethod] = useState<"card" | "ach">("card");
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [sharedNote, setSharedNote] = useState(false);

  // Private Note & Nickname editor state
  const [editNickname, setEditNickname] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editRemember, setEditRemember] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [editorExpanded, setEditorExpanded] = useState(false);

  const applyServerState = useCallback((state: SessionActivityState) => {
    setBalanceUsd(state.balanceUsd);
    setRecords(state.records);
    setAnnotations(state.annotations);
  }, []);

  const refreshDevnetBalance = useCallback(
    async (addr: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setCheckingDeposit(true);
        setDepositNotice(null);
      }
      try {
        const res = await fetch("/api/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "checkDevnetDeposits",
            walletAddress: addr,
          }),
        });
        const data = (await res.json()) as {
          state?: SessionActivityState;
          spendableDevnetUsdc?: number;
          devnetSol?: number;
          solUsdPrice?: number | null;
          newlyCreditedCount?: number;
        };
        if (data.state) applyServerState(data.state);
        if (typeof data.spendableDevnetUsdc === "number") {
          setSpendableDevnetUsdc(data.spendableDevnetUsdc);
        }
        if (typeof data.devnetSol === "number") {
          setDevnetSol(data.devnetSol);
        }
        if (typeof data.solUsdPrice === "number") {
          setSolUsdPrice(data.solUsdPrice);
        }
        if (data.newlyCreditedCount && data.newlyCreditedCount > 0) {
          setDepositNotice(
            `Confirmed ${data.newlyCreditedCount} new Solana Devnet USDC deposit(s) in Activity.`
          );
        } else if (!opts?.silent) {
          setDepositNotice(
            `Checked Devnet: ${Number(data.spendableDevnetUsdc ?? 0).toFixed(2)} spendable USDC.`
          );
        }
      } catch {
        if (!opts?.silent) {
          setDepositNotice("Could not reach Solana Devnet RPC right now.");
        }
      } finally {
        if (!opts?.silent) {
          setCheckingDeposit(false);
        }
      }
    },
    [applyServerState]
  );

  // Hydrate persistent session-isolated Activity & local Devnet wallet on load
  useEffect(() => {
    let savedProvider: WalletProviderId | null = null;
    try {
      const p = window.localStorage.getItem(WALLET_PROVIDER_STORAGE_KEY);
      if (p === "devnet-local" || p === "phantom" || p === "solflare" || p === "coinbase-cdp") {
        savedProvider = p;
        if (p !== "coinbase-cdp") {
          manualWalletOverrideRef.current = true;
        }
        setWalletProvider(p);
      }
      const savedMode = window.localStorage.getItem(PAYMENT_MODE_STORAGE_KEY);
      if (savedMode === "demo" || savedMode === "devnet" || savedMode === "production") {
        setPaymentMode(savedMode);
      }
      const savedPending = window.localStorage.getItem(PENDING_ORDER_STORAGE_KEY);
      if (savedPending) {
        setPendingRecoveryOrder(JSON.parse(savedPending) as PendingDevnetOrder);
      }
      const savedAuto = window.localStorage.getItem(AUTO_CONVERT_STORAGE_KEY);
      if (savedAuto) {
        const parsed = JSON.parse(savedAuto) as Partial<AutoConvertConfig>;
        setAutoConvert({
          enabled: Boolean(parsed.enabled),
          asset: parsed.asset || "SOL",
          assetMint: parsed.assetMint,
          allowedMints: Array.isArray(parsed.allowedMints) ? parsed.allowedMints : [],
          maxPerPaymentUsd:
            typeof parsed.maxPerPaymentUsd === "number" && parsed.maxPerPaymentUsd > 0
              ? parsed.maxPerPaymentUsd
              : 25,
        });
      }
    } catch {
      // ignore storage errors
    }

    fetch("/api/activity")
      .then((r) => r.json())
      .then((s: SessionActivityState) => {
        if (Array.isArray(s.records)) applyServerState(s);
      })
      .catch(() => {})
      .finally(() => {
        setSessionReady(true);
      });

    fetch("/api/gaian/production")
      .then((r) => r.json())
      .then((p: ProductionReadiness) => {
        if (typeof p.productionEnabled === "boolean") setProductionReadiness(p);
      })
      .catch(() => {});

    fetch("/api/orders?env=production")
      .then((r) => r.json())
      .then(
        (d: {
          user?: { walletAddress?: string | null; authProvider?: string | null };
        }) => {
          if (
            d.user?.authProvider === "external-ed25519-verified" &&
            d.user?.walletAddress
          ) {
            setVerifiedExternalAddress(d.user.walletAddress);
            if (savedProvider === "phantom" || savedProvider === "solflare") {
              setWalletAddress((prev) => prev || d.user!.walletAddress || null);
              fetchMainnetBalances(d.user.walletAddress).then(setMainnetBalances).catch(() => {});
            }
          }
        }
      )
      .catch(() => {});

    const localAdapter = new LocalDevnetWalletAdapter();
    localAdapterRef.current = localAdapter;
    if (savedProvider === "phantom" || savedProvider === "solflare") {
      const extAdapter = new ExternalSolanaWalletAdapter(savedProvider as "phantom" | "solflare");
      activeAdapterRef.current = extAdapter;
      extAdapter
        .connect()
        .then((addr) => {
          setWalletAddress(addr);
          refreshDevnetBalance(addr, { silent: true });
          fetchMainnetBalances(addr).then(setMainnetBalances).catch(() => {});
        })
        .catch(() => {
          // Extension may require click if not auto-approved; keep verified address hydrated from /api/orders
        });
    } else if (savedProvider !== "coinbase-cdp") {
      activeAdapterRef.current = localAdapter;
      localAdapter.connect().then((addr) => {
        setWalletAddress(addr);
        refreshDevnetBalance(addr, { silent: true });
      });
    }
  }, [applyServerState, refreshDevnetBalance]);

  // Auto-poll Solana Devnet or Mainnet for incoming deposits every 5s while on Receive Crypto address screen
  useEffect(() => {
    if (flow.name !== "receive_crypto" || flow.step !== "address" || !walletAddress) return;
    if (paymentMode === "production") {
      fetchMainnetBalances(walletAddress).then(setMainnetBalances).catch(() => {});
      const id = window.setInterval(() => {
        fetchMainnetBalances(walletAddress).then(setMainnetBalances).catch(() => {});
      }, 5000);
      return () => window.clearInterval(id);
    }
    refreshDevnetBalance(walletAddress, { silent: true });
    const id = window.setInterval(() => {
      refreshDevnetBalance(walletAddress, { silent: true });
    }, 5000);
    return () => window.clearInterval(id);
  }, [flow, walletAddress, paymentMode, refreshDevnetBalance]);

  // Generate Solana Pay QR when Receive Crypto address screen opens
  useEffect(() => {
    if (flow.name !== "receive_crypto" || flow.step !== "address" || !walletAddress) return;
    const isProd = paymentMode === "production";
    const mint = isProd ? DFLOW_TOKENS.USDC.mint : SOLANA_DEVNET_USDC_MINT;
    const label = isProd ? "BahtFlow%20Mainnet" : "BahtFlow%20Devnet";
    const solanaPayUri = `solana:${walletAddress}?spl-token=${mint}&label=${label}`;
    QRCode.toDataURL(solanaPayUri, { width: 220, margin: 1 })
      .then(setSolanaPayQrDataUrl)
      .catch(() => setSolanaPayQrDataUrl(null));
  }, [flow, walletAddress]);

  const getTxDisplayNickname = useCallback(
    (tx: ImmutablePaymentRecord): { nickname: string | null; identityChanged: boolean } => {
      if (tx.matchKey && annotations.rememberedRules[tx.matchKey]) {
        const rule = annotations.rememberedRules[tx.matchKey];
        if (
          rule.expectedOfficialName &&
          rule.expectedOfficialName.trim().toLowerCase() !==
            tx.providerRecipientName.trim().toLowerCase()
        ) {
          return { nickname: null, identityChanged: true };
        }
        return { nickname: rule.nickname, identityChanged: false };
      }
      return {
        nickname: annotations.nicknamesByTxId[tx.id]?.trim() || null,
        identityChanged: false,
      };
    },
    [annotations]
  );

  const activeReceiptTx =
    flow.name === "receipt" ? records.find((t) => t.id === flow.txId) ?? null : null;

  useEffect(() => {
    setSharedNote(false);
    setConfirmNotice(null);
    if (flow.name !== "receipt" || !activeReceiptTx) return;
    const rule = activeReceiptTx.matchKey
      ? annotations.rememberedRules[activeReceiptTx.matchKey]
      : undefined;
    const perTxNick = annotations.nicknamesByTxId[activeReceiptTx.id];
    setEditNickname(rule?.nickname ?? perTxNick ?? "");
    setEditNote(annotations.notesByTxId[activeReceiptTx.id] ?? "");
    setEditRemember(Boolean(rule));
    setSavedFeedback(null);
    setEditorExpanded(!flow.fromPayment);
  }, [flow, activeReceiptTx, annotations]);

  const stopCamera = useCallback(async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // ignore
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const routeFromParsedQr = useCallback(
    async (rawQr: string, simulatedProviderName?: string, emojiOverride?: string) => {
      await stopCamera();
      const parsed = parseThaiPromptPayQr(rawQr);
      if (!parsed.validCrc || !parsed.isThailandThb) {
        setCameraError("Invalid Thai PromptPay QR. Please try again.");
        return;
      }
      setCameraError(null);
      const identity = resolveRecipientIdentity({
        parsed,
        providerBeneficiaryName: simulatedProviderName,
      });
      const emoji = emojiOverride || "🏪";

      if (parsed.amountThb && parsed.amountThb > 0) {
        setFlow({
          name: "confirm",
          identity,
          emoji,
          rawQr,
          parsed,
          amountThb: parsed.amountThb,
        });
      } else {
        setNumStr("120");
        setFlow({ name: "amount", identity, emoji, rawQr, parsed });
      }
    },
    [stopCamera]
  );

  const handleSamplePick = (s: SampleQrOption) => {
    const providerName =
      s.id === "mango"
        ? "SOMCHAI JAIDEE"
        : s.id === "coffee"
          ? "SUKHUMVIT ROASTERS CO., LTD."
          : "SILOM NOODLE HOUSE";
    routeFromParsedQr(s.qr, providerName, s.emoji);
  };

  useEffect(() => {
    if (flow.name !== "scan") {
      stopCamera();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const scanner = new Html5Qrcode("bf-hybrid-qr-reader");
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            routeFromParsedQr(decoded);
          },
          () => {}
        );
        if (!cancelled) setCameraActive(true);
      } catch {
        if (!cancelled) {
          setCameraActive(false);
          setCameraError("Camera unavailable here — upload a QR photo or tap a sample below.");
        }
      }
    })();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [flow.name, routeFromParsedQr, stopCamera]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("bf-hybrid-qr-file-tmp");
      const decoded = await scanner.scanFile(file, true);
      scanner.clear();
      await routeFromParsedQr(decoded);
    } catch {
      setCameraError("Could not detect a PromptPay QR in that image.");
    }
  }

  function pressNumpad(k: string) {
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

  // Physical keyboard support for Static QR Numpad
  useEffect(() => {
    if (flow.name !== "amount") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pressNumpad(e.key);
      } else if (e.key === ".") {
        e.preventDefault();
        pressNumpad(".");
      } else if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        pressNumpad("del");
      } else if (e.key === "Enter") {
        const minOk = paymentMode !== "devnet" || (numericThb >= 30 && numericThb <= 10000);
        if (numericThb > 0 && minOk) {
          e.preventDefault();
          setFlow({
            name: "confirm",
            identity: flow.identity,
            emoji: flow.emoji,
            rawQr: flow.rawQr,
            parsed: flow.parsed,
            amountThb: numericThb,
          });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flow, numericThb, paymentMode]);

  const fetchLiveGaianQuote = useCallback(
    async (rawQr: string, amountThb: number, modeOverride?: PaymentMode) => {
      if (!walletAddress) return;
      const activeMode = modeOverride ?? paymentMode;
      setQuoteLoading(true);
      setQuoteError(null);
      setConfirmError(null);
      try {
        if (activeMode === "production") {
          const useLiveProd = productionReadiness.productionEnabled;
          const res = await fetch(
            useLiveProd ? "/api/gaian/production" : "/api/gaian/onboarding",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(
                useLiveProd
                  ? { action: "quote", qrCode: rawQr, amountThb }
                  : { action: "previewQuote", qrCode: rawQr, amountThb }
              ),
            }
          );
          const data = (await res.json()) as {
            error?: string;
            quote?: {
              quoteId?: string;
              settlementAmount?: number | string;
              settlementBaseUsd?: number | string;
              settlementCurrency?: string;
              fxRate?: number;
              exchangeRate?: string;
              feeUsd?: number;
              protocolFeeUsd?: number | string;
              minimumFeeUsd?: number | string;
              tenantFeeUsd?: number | string;
              totalFeeUsd?: number;
              beneficiaryName?: string | null;
              quoteToken?: string;
            };
          };
          if (!res.ok || !data.quote) {
            throw new Error(data.error || "Could not fetch Gaian Production quote.");
          }
          const settlementAmt = Number(data.quote.settlementAmount ?? 0);
          const fx =
            data.quote.fxRate ??
            (Number.parseFloat(data.quote.exchangeRate || "0") || FX_THB_PER_USD);
          const computedComponentsFee =
            (Number(data.quote.protocolFeeUsd ?? 0) || 0) +
            (Number(data.quote.minimumFeeUsd ?? 0) || 0) +
            (Number(data.quote.tenantFeeUsd ?? 0) || 0);
          const fee =
            Number(data.quote.feeUsd ?? 0) ||
            Number(data.quote.totalFeeUsd ?? 0) ||
            computedComponentsFee;
          const baseUsdVal =
            Number(data.quote.settlementBaseUsd ?? 0) ||
            Math.max(0, settlementAmt - fee);
          const benName =
            data.quote.beneficiaryName && data.quote.beneficiaryName !== "UNKNOWN"
              ? data.quote.beneficiaryName
              : null;
          setLiveQuote({
            quoteId: data.quote.quoteId || `prod-preview-${Date.now()}`,
            quoteToken: data.quote.quoteToken || "",
            settlementAmount: Number.isFinite(settlementAmt) ? settlementAmt : 0,
            settlementBaseUsd: Number.isFinite(baseUsdVal) ? baseUsdVal : undefined,
            settlementCurrency: data.quote.settlementCurrency || "USDC",
            fxRate: fx,
            feeUsd: fee,
            beneficiaryName: benName,
            expiresAtMs: Date.now() + 90_000,
          });
          setQuoteNowMs(Date.now());
          return;
        }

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
            tokenSymbol: string;
          };
          quoteToken?: string;
        };
        if (!res.ok || !data.quote || !data.quoteToken) {
          throw new Error(data.error || "Could not fetch Gaian Devnet quote.");
        }
        const totalUsdc = Number.parseFloat(data.quote.cryptoAmountFormatted);
        setLiveQuote({
          quoteId: data.quote.quoteId,
          quoteToken: data.quoteToken,
          settlementAmount: Number.isFinite(totalUsdc) ? totalUsdc : 0,
          settlementCurrency: data.quote.tokenSymbol || "USDC",
          fxRate: data.quote.exchangeRateThbPerUsd || FX_THB_PER_USD,
          feeUsd: data.quote.providerFeeUsd || 0,
          expiresAtMs: data.quote.expiresAt || Date.now() + 90_000,
        });
        setQuoteNowMs(Date.now());
      } catch (err) {
        setLiveQuote(null);
        setQuoteError(err instanceof Error ? err.message : "Failed to fetch live quote.");
      } finally {
        setQuoteLoading(false);
      }
    },
    [walletAddress, paymentMode, productionReadiness.productionEnabled]
  );

  // Fetch a live Gaian quote automatically when entering Review & Confirm in Devnet or Production mode
  useEffect(() => {
    if (flow.name !== "confirm" || paymentMode === "demo") {
      setLiveQuote(null);
      setQuoteError(null);
      return;
    }
    setConfirmError(null);
    fetchLiveGaianQuote(flow.rawQr, flow.amountThb, paymentMode);
  }, [flow, paymentMode, fetchLiveGaianQuote]);

  // 1s tick for live quote expiry countdown
  useEffect(() => {
    if (flow.name !== "confirm" || paymentMode === "demo" || !liveQuote) return;
    const id = window.setInterval(() => setQuoteNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [flow.name, paymentMode, liveQuote]);

  async function submitDevnetPayment(params: {
    identity: RecipientIdentity;
    emoji: string;
    rawQr: string;
    amountThb: number;
    overrideUsdcAvailable?: number;
  }) {
    if (submittingRef.current) return;
    const isProd = paymentMode === "production";
    if (isProd && !productionReadiness.productionEnabled) {
      setConfirmError("Production payments are disabled by kill-switch (PRODUCTION_PAYMENTS_ENABLED != 'true').");
      return;
    }
    const apiBase = isProd ? "/api/gaian/production" : "/api/gaian/sandbox";
    const adapter = activeAdapterRef.current;
    if (!adapter || !walletAddress) {
      setConfirmError(`Connect a Solana ${isProd ? "Mainnet" : "Devnet"} wallet in Manage funds first.`);
      return;
    }
    if (!liveQuote) {
      setConfirmError("Waiting for a live Gaian quote. Tap Refresh.");
      return;
    }
    if (liveQuote.expiresAtMs <= Date.now()) {
      setConfirmError("Quote expired. Refreshing quote — please review and tap Pay again.");
      await fetchLiveGaianQuote(params.rawQr, params.amountThb, paymentMode);
      return;
    }
    const availableUsdc =
      params.overrideUsdcAvailable ??
      (isProd ? (mainnetBalances?.usdc ?? 0) : spendableDevnetUsdc);
    if (availableUsdc < liveQuote.settlementAmount) {
      setConfirmError(
        `Insufficient ${isProd ? "Mainnet" : "Devnet"} USDC (${availableUsdc.toFixed(2)} available, ${liveQuote.settlementAmount.toFixed(2)} needed).`
      );
      return;
    }

    submittingRef.current = true;
    setConfirmError(null);

    const match = matchRememberedNickname({
      identity: params.identity,
      rules: annotations.rememberedRules,
    });
    const displayLabel = match.nickname || params.identity.providerRecipientName;

    setFlow({
      name: "processing",
      displayLabel,
      amountThb: params.amountThb,
      totalUsd: liveQuote.settlementAmount,
    });

    const savePending = (p: PendingDevnetOrder | null) => {
      setPendingRecoveryOrder(p);
      try {
        if (p) window.localStorage.setItem(PENDING_ORDER_STORAGE_KEY, JSON.stringify(p));
        else window.localStorage.removeItem(PENDING_ORDER_STORAGE_KEY);
      } catch {
        // ignore
      }
    };

    try {
      setProcessingStatusText(
        isProd ? "Creating Gaian production order..." : "Creating Gaian sandbox order..."
      );
      const placeRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "placeOrder",
          quoteId: liveQuote.quoteId,
          quoteToken: liveQuote.quoteToken,
          ...(isProd ? { amountThb: params.amountThb, qrCode: params.rawQr } : {}),
        }),
      });
      const placeData = (await placeRes.json()) as {
        error?: string;
        order?: { orderId: string; settlementAmount?: number; orderToken?: string };
        orderToken?: string;
      };
      const resolvedOrderToken = placeData.orderToken || placeData.order?.orderToken;
      if (!placeRes.ok || !placeData.order?.orderId || !resolvedOrderToken) {
        throw new Error(placeData.error || "Failed to place Gaian order.");
      }
      const { orderId } = placeData.order;
      const orderToken = resolvedOrderToken;

      // Persist server-side order in SQLite with idempotency key for cross-device recovery
      let serverOrderId: string | null = null;
      try {
        const ordRes = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create",
            environment: isProd ? "production" : "testnet",
            idempotencyKey: liveQuote.quoteId,
            provider: isProd ? "gaian-production" : "gaian-sandbox",
            providerOrderId: orderId,
            recipientName: params.identity.providerRecipientName,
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
        if (ordData.order?.orderId) {
          serverOrderId = ordData.order.orderId;
        }
      } catch {
        // non-blocking fallback if local DB unavailable
      }

      const pending: PendingDevnetOrder = {
        orderId,
        orderToken,
        amountThb: params.amountThb,
        recipientName: params.identity.providerRecipientName,
        createdAt: new Date().toISOString(),
      };
      savePending(pending);

      setProcessingStatusText("Preparing Candide Kora 0-SOL sponsored transaction...");
      const prepRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepareGasless",
          orderId,
          orderToken,
          userAddress: walletAddress,
        }),
      });
      const prepData = (await prepRes.json()) as {
        error?: string;
        sponsoredTx?: {
          feePayerAddress: string;
          unsignedTransactionBase64: string;
          estimatedUserFeeUsdc?: string;
        };
        prepared?: {
          feePayerAddress: string;
          unsignedTransactionBase64: string;
          estimatedUserFeeUsdc?: string;
        };
      };
      const txToSign = prepData.sponsoredTx || prepData.prepared;
      if (!prepRes.ok || !txToSign) {
        throw new Error(prepData.error || "Failed to prepare Candide Kora transaction.");
      }
      const actualNetworkFeeUsdc = Number.parseFloat(txToSign.estimatedUserFeeUsdc || "0") || 0;

      setProcessingStatusText(`Waiting for ${adapter.meta.displayName} signature (0 SOL gas)...`);
      let partiallySignedTransaction: string;
      try {
        partiallySignedTransaction = await adapter.signTransaction(
          txToSign.unsignedTransactionBase64,
          txToSign.feePayerAddress
        );
      } catch (signErr) {
        savePending(null);
        const msg = signErr instanceof Error ? signErr.message : "Signature rejected.";
        setConfirmError(`Wallet signature cancelled: ${msg} No funds were moved.`);
        setFlow({
          name: "confirm",
          identity: params.identity,
          emoji: params.emoji,
          rawQr: params.rawQr,
          parsed: parseThaiPromptPayQr(params.rawQr),
          amountThb: params.amountThb,
        });
        return;
      }

      setProcessingStatusText("Broadcasting gasless USDC transfer via Candide Kora...");
      const subRes = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submitGasless",
          orderId,
          orderToken,
          partiallySignedTransaction,
        }),
      });
      const subData = (await subRes.json()) as {
        error?: string;
        submission?: { onChainTxHash: string };
      };
      if (!subRes.ok || !subData.submission?.onChainTxHash) {
        throw new Error(subData.error || "Kora gasless broadcast failed.");
      }
      const txHash = subData.submission.onChainTxHash;
      savePending({ ...pending, txHash });
      if (serverOrderId) {
        fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "transition",
            orderId: serverOrderId,
            toStatus: "ONCHAIN_CONFIRMED",
            onChainTxSig: txHash,
            note: "Candide Kora broadcast confirmed",
          }),
        }).catch(() => {});
      }

      setProcessingStatusText("Verifying on-chain transfer with Gaian...");
      await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verifyOrder",
          orderId,
          orderToken,
          transactionHash: txHash,
        }),
      });

      setProcessingStatusText(
        isProd ? "Confirming PromptPay settlement..." : "Confirming PromptPay sandbox settlement..."
      );
      let settled = false;
      let terminalError: string | null = null;
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        const stRes = await fetch(apiBase, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "getOrderStatus",
            orderId,
            orderToken,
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
        // Keep pendingRecoveryOrder if uncertain so user never double-pays
        const msg =
          terminalError ||
          "Settlement confirmation timed out. Check order status in Manage funds before retrying.";
        setConfirmError(msg);
        if (terminalError) savePending(null);
        setFlow({
          name: "confirm",
          identity: params.identity,
          emoji: params.emoji,
          rawQr: params.rawQr,
          parsed: parseThaiPromptPayQr(params.rawQr),
          amountThb: params.amountThb,
        });
        return;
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

      savePending(null);
      if (isProd) {
        fetchMainnetBalances(walletAddress).then(setMainnetBalances).catch(() => {});
      } else {
        await refreshDevnetBalance(walletAddress, { silent: true });
      }

      const nowTime = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const recRes = await fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recordRealTestnetPayment",
          record: {
            emoji: params.emoji,
            providerRecipientName: params.identity.providerRecipientName,
            identifierLabel: params.identity.identifierLabel,
            matchKey: params.identity.matchKey,
            rememberEligible: params.identity.rememberEligible,
            rememberIneligibleReason: params.identity.rememberIneligibleReason,
            amountThb: params.amountThb,
            feeUsd: liveQuote.feeUsd,
            amountUsd: liveQuote.settlementAmount,
            networkFeeUsdc: actualNetworkFeeUsdc,
            networkScope: isProd ? "mainnet" : "devnet",
            time: `Today, ${nowTime}`,
            ref: orderId,
            onChainTxSig: txHash,
          },
        }),
      });
      const recData = (await recRes.json()) as {
        state?: SessionActivityState;
        createdId?: string;
      };
      if (recData.state && recData.createdId) {
        applyServerState(recData.state);
        setSharedNote(false);
        setFlow({ name: "receipt", txId: recData.createdId, fromPayment: true });
      }
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : "Devnet payment failed.");
      setFlow({
        name: "confirm",
        identity: params.identity,
        emoji: params.emoji,
        rawQr: params.rawQr,
        parsed: parseThaiPromptPayQr(params.rawQr),
        amountThb: params.amountThb,
      });
    } finally {
      submittingRef.current = false;
    }
  }

  async function submitPayment(params: {
    identity: RecipientIdentity;
    emoji: string;
    amountThb: number;
  }) {
    if (submittingRef.current) return;
    submittingRef.current = true;

    const baseUsd = params.amountThb / FX_THB_PER_USD;
    const feeUsd = Number((baseUsd * SERVICE_FEE_RATE).toFixed(2));
    const totalUsd = Number((baseUsd + feeUsd).toFixed(2));
    const match = matchRememberedNickname({
      identity: params.identity,
      rules: annotations.rememberedRules,
    });

    setFlow({
      name: "processing",
      displayLabel: match.nickname || params.identity.providerRecipientName,
      amountThb: params.amountThb,
      totalUsd,
    });

    const ref = `BF-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const nowTime = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

    try {
      await new Promise((r) => setTimeout(r, 1100));
      const res = await fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recordPayment",
          record: {
            emoji: params.emoji,
            providerRecipientName: params.identity.providerRecipientName,
            identifierLabel: params.identity.identifierLabel,
            matchKey: params.identity.matchKey,
            rememberEligible: params.identity.rememberEligible,
            rememberIneligibleReason: params.identity.rememberIneligibleReason,
            amountThb: params.amountThb,
            feeUsd,
            amountUsd: totalUsd,
            time: `Today, ${nowTime}`,
            ref,
          },
        }),
      });
      const data = (await res.json()) as {
        state?: SessionActivityState;
        createdId?: string;
      };
      if (data.state && data.createdId) {
        applyServerState(data.state);
        setSharedNote(false);
        setFlow({ name: "receipt", txId: data.createdId, fromPayment: true });
      }
    } finally {
      submittingRef.current = false;
    }
  }

  async function savePrivateDetails(
    tx: ImmutablePaymentRecord,
    overrides?: { nickname?: string; note?: string; remember?: boolean; label?: string }
  ) {
    const nickname = overrides?.nickname !== undefined ? overrides.nickname : editNickname;
    const note = overrides?.note !== undefined ? overrides.note : editNote;
    const remember = overrides?.remember !== undefined ? overrides.remember : editRemember;

    const res = await fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "updateAnnotations",
        txId: tx.id,
        nickname,
        note,
        remember,
      }),
    });
    const data = (await res.json()) as { state?: SessionActivityState };
    if (data.state) {
      applyServerState(data.state);
      setSavedFeedback(overrides?.label || "Saved");
      setTimeout(() => setSavedFeedback(null), 1800);
    }
  }

  async function forgetSavedRecipient(matchKey: string) {
    const res = await fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "forgetRecipient", matchKey }),
    });
    const data = (await res.json()) as { state?: SessionActivityState };
    if (data.state) {
      applyServerState(data.state);
      setEditRemember(false);
      setSavedFeedback("Recipient forgotten");
      setTimeout(() => setSavedFeedback(null), 1800);
    }
  }

  async function completeTopUp() {
    const feePct = addMethod === "card" ? 0.0244 : 0.005;
    const feeUsd = Number((addUsd * feePct).toFixed(2));
    const netUsd = Number((addUsd - feeUsd).toFixed(2));
    const res = await fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "recordTopUp",
        topUp: {
          methodLabel:
            addMethod === "card" ? "Apple Pay / Debit Card" : "US Bank (ACH)",
          netUsd,
          feeUsd,
          ref: `TOP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        },
      }),
    });
    const data = (await res.json()) as { state?: SessionActivityState };
    if (data.state) applyServerState(data.state);
    setFlow({ name: "tabs" });
    setTab("home");
  }

  async function connectWalletProvider(providerId: WalletProviderId) {
    setWalletError(null);
    setWalletSignTestStatus(null);
    setRevealedSecret(null);
    try {
      let adapter: WalletAdapter;
      if (providerId === "devnet-local") {
        manualWalletOverrideRef.current = true;
        adapter = localAdapterRef.current ?? new LocalDevnetWalletAdapter();
        localAdapterRef.current = adapter as LocalDevnetWalletAdapter;
      } else if (providerId === "phantom" || providerId === "solflare") {
        manualWalletOverrideRef.current = true;
        adapter = new ExternalSolanaWalletAdapter(providerId as "phantom" | "solflare");
      } else {
        manualWalletOverrideRef.current = false;
        setWalletProvider("coinbase-cdp");
        if (!cdp.cdpConfigured) {
          setWalletError(
            CDP_EMBEDDED_META.unavailableReason ||
              "Set NEXT_PUBLIC_CDP_PROJECT_ID in .env.local to enable Coinbase Embedded Wallet."
          );
          return;
        }
        if (!cdp.isSignedIn || !cdp.cdpSolanaAddress) {
          setWalletError("Use the Coinbase sign-in button below to create or open your embedded wallet.");
          return;
        }
        adapter = new CdpEmbeddedWalletAdapter({
          address: cdp.cdpSolanaAddress,
          signTransactionBase64: cdp.signSolanaTxBase64,
          disconnect: cdp.signOut,
        });
      }
      const addr = await adapter.connect();
      activeAdapterRef.current = adapter;
      setWalletProvider(providerId);
      try {
        window.localStorage.setItem(WALLET_PROVIDER_STORAGE_KEY, providerId);
      } catch {
        // ignore
      }
      setWalletAddress(addr);
      refreshDevnetBalance(addr, { silent: true });
      if (sessionReady) {
        Promise.resolve(
          providerId === "coinbase-cdp" ? cdp.getAccessToken() : undefined
        )
          .then((cdpAccessToken) =>
            fetch("/api/orders", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "linkAccount",
                walletAddress: addr,
                authProvider: providerId,
                ...(cdpAccessToken ? { cdpAccessToken } : {}),
              }),
            })
          )
          .then(() => refreshIdentityStatus())
          .catch(() => {});
      }
      fetchMainnetBalances(addr).then(setMainnetBalances).catch(() => {});
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : "Could not connect wallet.");
    }
  }

  // Auto-bind Coinbase Embedded Wallet on sign-in or reload, and persist/restore account state
  useEffect(() => {
    if (!sessionReady) return;
    const justSignedIn = !prevCdpSignedInRef.current && cdp.isSignedIn;
    prevCdpSignedInRef.current = cdp.isSignedIn;

    if (cdp.isSignedIn && cdp.cdpSolanaAddress) {
      if (manualWalletOverrideRef.current && !justSignedIn) return;
      if (!justSignedIn && walletProvider !== "coinbase-cdp") return;
      if (walletProvider !== "coinbase-cdp") {
        manualWalletOverrideRef.current = false;
        setWalletProvider("coinbase-cdp");
      }
      try {
        window.localStorage.setItem(WALLET_PROVIDER_STORAGE_KEY, "coinbase-cdp");
      } catch {
        // ignore
      }
      const adapter = new CdpEmbeddedWalletAdapter({
        address: cdp.cdpSolanaAddress,
        signTransactionBase64: cdp.signSolanaTxBase64,
        disconnect: cdp.signOut,
      });
      activeAdapterRef.current = adapter;
      setWalletAddress(cdp.cdpSolanaAddress);
      setWalletError(null);
      refreshDevnetBalance(cdp.cdpSolanaAddress, { silent: true });

      // Link wallet to server-side SQLite user using silent Coinbase access token verification
      Promise.resolve(cdp.getAccessToken())
        .then((cdpAccessToken) =>
          fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "linkAccount",
              walletAddress: cdp.cdpSolanaAddress,
              authProvider: "coinbase-cdp",
              cdpAccessToken: cdpAccessToken || undefined,
            }),
          })
        )
        .then(() => fetch("/api/orders?env=testnet"))
        .then((r) => r.json())
        .then((d: { pendingRecovery?: Array<{ orderId: string; providerOrderId?: string | null; amountThb: number; recipientName: string; createdAt: number }> }) => {
          const first = d.pendingRecovery?.[0];
          if (first) {
            setPendingRecoveryOrder((prev) =>
              prev ?? {
                orderId: first.providerOrderId || first.orderId,
                orderToken: "",
                amountThb: first.amountThb,
                recipientName: first.recipientName,
                createdAt: new Date(first.createdAt).toISOString(),
              }
            );
          }
        })
        .catch(() => {});
    } else if (walletProvider === "coinbase-cdp" && !cdp.isSignedIn) {
      activeAdapterRef.current = null;
      setWalletAddress("");
      setSpendableDevnetUsdc(0);
    }
  }, [
    sessionReady,
    walletProvider,
    cdp.isSignedIn,
    cdp.cdpSolanaAddress,
    cdp.getAccessToken,
    cdp.signSolanaTxBase64,
    cdp.signOut,
    refreshDevnetBalance,
  ]);

  async function verifyExternalWalletOwnership() {
    const adapter = activeAdapterRef.current;
    if (!adapter?.signMessage || !walletAddress) {
      setWalletError("Connect Phantom or Solflare first to verify ownership.");
      return;
    }
    setVerifyWalletBusy(true);
    setWalletError(null);
    try {
      const chRes = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "challenge", walletAddress }),
      });
      const chData = (await chRes.json()) as {
        error?: string;
        challenge?: {
          walletAddress: string;
          message: string;
          challengeToken: string;
          expiresAt: number;
        };
      };
      if (!chRes.ok || !chData.challenge) {
        throw new Error(chData.error || "Could not create ownership challenge.");
      }
      const sig = await adapter.signMessage(chData.challenge.message);
      const linkRes = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "linkAccount",
          walletAddress,
          authProvider: walletProvider,
          externalSignature: sig,
          challengeMessage: chData.challenge.message,
          challengeToken: chData.challenge.challengeToken,
          challengeExpiresAt: chData.challenge.expiresAt,
        }),
      });
      const linkData = (await linkRes.json()) as { error?: string };
      if (!linkRes.ok) {
        throw new Error(linkData.error || "Wallet ownership verification failed.");
      }
      setVerifiedExternalAddress(walletAddress);
      await refreshIdentityStatus();
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : "Ownership verification failed.");
    } finally {
      setVerifyWalletBusy(false);
    }
  }

  async function runWalletDryRunSignTest() {
    const adapter = activeAdapterRef.current;
    if (!adapter || !walletAddress) {
      setWalletSignTestStatus("Connect a wallet first.");
      return;
    }
    setWalletSignTestBusy(true);
    setWalletSignTestStatus(null);
    try {
      const unsignedBase64 = buildDryRunSignTestTxBase64(
        walletAddress,
        "11111111111111111111111111111111"
      );
      const signedBase64 = await adapter.signTransaction(unsignedBase64, walletAddress);
      setWalletSignTestStatus(
        `Signature verified via ${adapter.meta.displayName} (${signedBase64.length} base64 chars, NOT broadcast).`
      );
    } catch (err) {
      setWalletSignTestStatus(
        err instanceof Error ? `Signing cancelled/failed: ${err.message}` : "Signing failed."
      );
    } finally {
      setWalletSignTestBusy(false);
    }
  }

  function switchPaymentMode(mode: PaymentMode) {
    setPaymentMode(mode);
    try {
      window.localStorage.setItem(PAYMENT_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    if (mode === "production" && walletAddress) {
      fetchMainnetBalances(walletAddress).then(setMainnetBalances).catch(() => {});
    }
  }

  async function resumePendingOrder() {
    if (!pendingRecoveryOrder) return;
    setRecoveryNotice("Checking Gaian sandbox status...");
    try {
      const res = await fetch("/api/gaian/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "getOrderStatus",
          orderId: pendingRecoveryOrder.orderId,
          orderToken: pendingRecoveryOrder.orderToken,
        }),
      });
      const data = (await res.json()) as {
        status?: { status: number; statusLabel: string };
      };
      const code = data.status?.status;
      if (code === 10 || code === 20 || code === 21 || code === 22) {
        setRecoveryNotice(
          `Order ${pendingRecoveryOrder.orderId} finalized: ${data.status?.statusLabel ?? code}.`
        );
        setPendingRecoveryOrder(null);
        window.localStorage.removeItem(PENDING_ORDER_STORAGE_KEY);
        if (walletAddress) refreshDevnetBalance(walletAddress, { silent: true });
      } else {
        setRecoveryNotice(
          `Order ${pendingRecoveryOrder.orderId} is still ${data.status?.statusLabel ?? "pending"}.`
        );
      }
    } catch {
      setRecoveryNotice("Could not check order status right now.");
    }
  }

  function updateAutoConvert(patch: Partial<AutoConvertConfig>) {
    setAutoConvert((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(AUTO_CONVERT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  const fetchManualConvertQuote = useCallback(
    async (asset: string, amountStr: string, mintOverride?: string, decimalsOverride?: number) => {
      const amt = Number.parseFloat(amountStr);
      if (!Number.isFinite(amt) || amt <= 0) {
        setConvertQuote(null);
        setConvertError(`Enter a positive ${asset} amount.`);
        return;
      }
      setConvertLoading(true);
      setConvertError(null);
      try {
        const q = await requestDFlowQuote({
          inputSymbol: asset,
          inputMint: mintOverride,
          decimals: decimalsOverride,
          inputAmountUi: amt,
          userPublicKey: walletAddress,
          slippageBps: 50,
        });
        setConvertQuote(q);
      } catch (err) {
        setConvertQuote(null);
        setConvertError(err instanceof Error ? err.message : "Failed to fetch conversion quote.");
      } finally {
        setConvertLoading(false);
      }
    },
    [walletAddress]
  );

  const refreshIdentityStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/gaian/onboarding");
      const data = (await res.json()) as {
        prodKeysConfigured?: boolean;
        kycStatus?: string;
        thMarketStatus?: string;
        rejectReason?: string | null;
      };
      setKycState((prev) => ({
        ...prev,
        prodKeysConfigured: Boolean(data.prodKeysConfigured),
        kycStatus: data.kycStatus ?? "NOT_STARTED",
        thMarketStatus: data.thMarketStatus ?? "NOT_STARTED",
        rejectReason: data.rejectReason ?? null,
      }));
    } catch {
      // ignore transient errors
    }
  }, []);

  async function startIdentityVerification() {
    setKycState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await fetch("/api/gaian/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ensureUserAndKycLink",
          walletAddress: walletAddress || undefined,
          callbackUrl: typeof window !== "undefined" ? window.location.href : undefined,
        }),
      });
      const data = (await res.json()) as {
        kycStatus?: string;
        thMarketStatus?: string;
        rejectReason?: string | null;
        kycUrl?: string | null;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not start identity verification.");
      }
      setKycState((prev) => ({
        ...prev,
        loading: false,
        kycStatus: data.kycStatus ?? prev.kycStatus,
        thMarketStatus: data.thMarketStatus ?? prev.thMarketStatus,
        rejectReason: data.rejectReason ?? null,
      }));
      if (data.kycUrl && typeof window !== "undefined") {
        window.open(data.kycUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      setKycState((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : "Verification setup failed.",
      }));
    }
  }

  // Hydrate Mainnet read-only balances, DFlow tier & initial quote when opening Manual Convert or Manage Funds
  useEffect(() => {
    if (flow.name !== "convert" && flow.name !== "manage_funds") return;
    if (flow.name === "manage_funds") {
      refreshIdentityStatus();
    }
    if (walletAddress) {
      fetchMainnetBalances(walletAddress)
        .then(setMainnetBalances)
        .catch(() => {});
    }
    if (flow.name !== "convert") return;
    setConvertNotice(null);
    fetch("/api/dflow")
      .then((r) => r.json())
      .then((d: { apiTier?: "production-key" | "dev-public" }) => {
        if (d.apiTier) setDflowTier(d.apiTier);
      })
      .catch(() => {});
    fetchManualConvertQuote(convertAsset, convertAmountStr, convertMint, convertDecimals);
  }, [flow.name, walletAddress, convertAsset, convertAmountStr, convertMint, convertDecimals, fetchManualConvertQuote]);

  // Auto Convert: when on Review & Confirm with USDC shortfall and either Auto Convert enabled or Production SOL available, request shortfall quote
  useEffect(() => {
    const prodHasSolFallback =
      paymentMode === "production" && (mainnetBalances?.sol ?? 0) >= 0.005;
    if (flow.name !== "confirm" || (!autoConvert.enabled && !prodHasSolFallback)) {
      setAutoConvertQuote(null);
      setAutoConvertError(null);
      return;
    }
    const baseUsd = flow.amountThb / FX_THB_PER_USD;
    const isLive = paymentMode === "devnet" || paymentMode === "production";
    const estTotal = isLive
      ? liveQuote?.settlementAmount ?? Number((baseUsd * (1 + SERVICE_FEE_RATE)).toFixed(2))
      : Number((baseUsd * (1 + SERVICE_FEE_RATE)).toFixed(2));
    const available =
      paymentMode === "production"
        ? (mainnetBalances?.usdc ?? 0)
        : paymentMode === "devnet"
          ? spendableDevnetUsdc
          : balanceUsd;
    const shortfall = estTotal - available;

    if (shortfall <= 0.001) {
      setAutoConvertQuote(null);
      setAutoConvertError(null);
      return;
    }

    const convertSymbol = autoConvert.enabled ? autoConvert.asset : "SOL";
    const convertMintAddr = autoConvert.enabled ? autoConvert.assetMint : DFLOW_TOKENS.SOL.mint;

    let cancelled = false;
    setAutoConvertLoading(true);
    setAutoConvertError(null);
    requestShortfallDFlowQuote({
      inputSymbol: convertSymbol,
      inputMint: convertMintAddr,
      shortfallUsdc: shortfall,
      userPublicKey: walletAddress,
      slippageBps: 50,
    })
      .then((q) => {
        if (cancelled) return;
        if (q.minExpectedUsdc > autoConvert.maxPerPaymentUsd) {
          setAutoConvertError(
            `Shortfall conversion (${q.minExpectedUsdc.toFixed(2)} USDC) exceeds your Auto Convert cap ($${autoConvert.maxPerPaymentUsd}).`
          );
          setAutoConvertQuote(null);
        } else {
          setAutoConvertQuote(q);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAutoConvertQuote(null);
          setAutoConvertError(err instanceof Error ? err.message : "Auto Convert quote failed.");
        }
      })
      .finally(() => {
        if (!cancelled) setAutoConvertLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    flow,
    autoConvert.enabled,
    autoConvert.asset,
    autoConvert.maxPerPaymentUsd,
    paymentMode,
    liveQuote,
    spendableDevnetUsdc,
    mainnetBalances,
    balanceUsd,
    walletAddress,
  ]);

  async function runManualConvert(availableSourceUi?: number) {
    if (!convertQuote) return;
    setConvertSimulating(true);
    setConvertError(null);
    setConvertNotice(null);
    try {
      const isLiveProdSwap =
        paymentMode === "production" && productionReadiness.productionEnabled;
      if (isLiveProdSwap) {
        const adapter = activeAdapterRef.current;
        if (!adapter || !walletAddress || !convertQuote.unsignedTransactionBase64) {
          throw new Error("Connect a verified Mainnet wallet first.");
        }
        const signedTx = await adapter.signTransaction(
          convertQuote.unsignedTransactionBase64,
          walletAddress
        );
        const bRes = await fetch("/api/dflow", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "broadcast",
            signedTransactionBase64: signedTx,
            quote: convertQuote,
            swapToken: convertQuote.swapToken,
          }),
        });
        const bData = (await bRes.json()) as {
          error?: string;
          result?: { signature: string };
        };
        if (!bRes.ok || !bData.result?.signature) {
          throw new Error(bData.error || "DFlow Mainnet swap failed.");
        }
        if (walletAddress) {
          fetchMainnetBalances(walletAddress).then(setMainnetBalances).catch(() => {});
        }
        setConvertNotice(
          `Mainnet swap confirmed (${convertQuote.inputAmountUi} ${convertQuote.inputSymbol} → ~${convertQuote.estimatedUsdc.toFixed(4)} USDC). Sig: ${bData.result.signature.slice(0, 8)}...`
        );
        return;
      }

      const sim = await executeSafeDFlowConversion({
        adapter: activeAdapterRef.current,
        quote: convertQuote,
        availableSourceUi,
        idempotencyKey: `manual_${convertQuote.inputMint}_${convertQuote.inputAmountUi}_${Date.now()}`,
      });
      const ref = `DFL-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const actRes = await fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recordConversion",
          conversion: {
            inputSymbol: sim.inputSymbol,
            inputAmountUi: sim.inputAmountUi,
            outputUsdc: sim.simulatedUsdcReceived,
            routeSummary: sim.routeSummary,
            modeLabel: "Manual Convert",
            ref,
          },
        }),
      });
      const actData = (await actRes.json()) as { state?: SessionActivityState };
      if (actData.state) applyServerState(actData.state);
      if (walletAddress) {
        fetchMainnetBalances(walletAddress).then(setMainnetBalances).catch(() => {});
      }
      setConvertNotice(
        `Simulated ${sim.inputAmountUi} ${sim.inputSymbol} → ${sim.simulatedUsdcReceived.toFixed(4)} USDC (${sim.txInspection.transactionVersion}, ${sim.txInspection.byteLength} bytes). Recorded in Activity.`
      );
    } catch (err) {
      setConvertError(err instanceof Error ? err.message : "Conversion simulation failed.");
    } finally {
      setConvertSimulating(false);
    }
  }

  async function authorizeAutoConvertAndPay(params: {
    identity: RecipientIdentity;
    emoji: string;
    rawQr: string;
    amountThb: number;
  }) {
    if (!autoConvertQuote) return;
    setConfirmError(null);
    setConfirmNotice(null);
    try {
      const matchedAsset = mainnetBalances?.assets.find(
        (a) => a.mint === autoConvertQuote.inputMint || a.symbol === autoConvertQuote.inputSymbol
      );
      const availableSourceUi =
        matchedAsset?.balanceUi ??
        (autoConvertQuote.inputSymbol === "SOL" ? mainnetBalances?.sol ?? 0 : 0);

      if (paymentMode === "production" && productionReadiness.productionEnabled) {
        const adapter = activeAdapterRef.current;
        if (!adapter || !walletAddress) {
          throw new Error("Connect a verified Mainnet wallet first.");
        }
        let quoteToUse = autoConvertQuote;
        if (!quoteToUse.swapTokenExpiresAtMs || quoteToUse.swapTokenExpiresAtMs <= Date.now() + 5000) {
          const shortfallNeeded = Math.max(
            0.05,
            (liveQuote?.settlementAmount ?? 1.84) - (mainnetBalances?.usdc ?? 0)
          );
          quoteToUse = await requestShortfallDFlowQuote({
            inputSymbol: quoteToUse.inputSymbol,
            inputMint: quoteToUse.inputMint,
            shortfallUsdc: shortfallNeeded,
            userPublicKey: walletAddress,
            slippageBps: 50,
          });
          setAutoConvertQuote(quoteToUse);
        }
        if (!quoteToUse.unsignedTransactionBase64) {
          throw new Error("Swap transaction unavailable. Please refresh quote.");
        }
        if (availableSourceUi < quoteToUse.inputAmountUi) {
          throw new Error(
            `Insufficient ${quoteToUse.inputSymbol} (${availableSourceUi.toFixed(4)} available).`
          );
        }
        setFlow({
          name: "processing",
          displayLabel: params.identity.providerRecipientName,
          amountThb: params.amountThb,
          totalUsd: liveQuote?.settlementAmount ?? 1.84,
        });
        setProcessingStatusText(
          `Step 1/2: Confirm DFlow ${quoteToUse.inputAmountUi.toFixed(4)} ${quoteToUse.inputSymbol} → USDC swap in your wallet...`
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
        const bData = (await bRes.json()) as {
          error?: string;
          result?: { signature: string };
        };
        if (!bRes.ok || !bData.result?.signature) {
          throw new Error(bData.error || "Mainnet DFlow swap failed.");
        }
        let refreshedUsdc = (mainnetBalances?.usdc ?? 0) + quoteToUse.minExpectedUsdc;
        try {
          const updatedBal = await fetchMainnetBalances(walletAddress);
          setMainnetBalances(updatedBal);
          if (updatedBal.usdc > (mainnetBalances?.usdc ?? 0)) {
            refreshedUsdc = updatedBal.usdc;
          }
        } catch {
          // keep conservative post-swap estimate
        }
        // Proceed immediately to the PromptPay USDC settlement; if settlement fails, USDC stays in wallet
        await submitDevnetPayment({ ...params, overrideUsdcAvailable: refreshedUsdc });
        return;
      }

      const sim = await executeSafeDFlowConversion({
        adapter: activeAdapterRef.current,
        quote: autoConvertQuote,
        availableSourceUi,
        maxPerPaymentUsd: autoConvert.maxPerPaymentUsd,
        idempotencyKey: `auto_${autoConvertQuote.inputMint}_${params.amountThb}_${Date.now()}`,
      });
      const ref = `AUTO-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const actRes = await fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recordConversion",
          conversion: {
            inputSymbol: sim.inputSymbol,
            inputAmountUi: sim.inputAmountUi,
            outputUsdc: sim.simulatedUsdcReceived,
            routeSummary: sim.routeSummary,
            modeLabel: "Auto Convert",
            ref,
          },
        }),
      });
      const actData = (await actRes.json()) as { state?: SessionActivityState };
      if (actData.state) applyServerState(actData.state);

      // Simulated conversions must NEVER increase spendable balances or appear as executed funds
      setConfirmNotice(
        `Dry-run simulation complete (${sim.inputAmountUi.toFixed(4)} ${sim.inputSymbol} → ~${sim.simulatedUsdcReceived.toFixed(2)} USDC). Logged as Simulated in Activity; spendable balances were not modified.`
      );
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : "Auto Convert failed.");
      setFlow({
        name: "confirm",
        identity: params.identity,
        emoji: params.emoji,
        rawQr: params.rawQr,
        parsed: parseThaiPromptPayQr(params.rawQr),
        amountThb: params.amountThb,
      });
    }
  }

  async function handleCheckDevnetDeposit() {
    if (!walletAddress) return;
    if (paymentMode === "production") {
      setCheckingDeposit(true);
      setDepositNotice(null);
      try {
        const b = await fetchMainnetBalances(walletAddress);
        setMainnetBalances(b);
        setDepositNotice(`Mainnet balance checked: ${b.usdc.toFixed(2)} USDC.`);
      } catch {
        setDepositNotice("Could not check Mainnet USDC balance.");
      } finally {
        setCheckingDeposit(false);
      }
      return;
    }
    await refreshDevnetBalance(walletAddress, { silent: false });
  }

  // Strictly separate Demo, Devnet, and Production Activity by active rail
  const railRecords = useMemo(() => {
    return records.filter((tx) => {
      if (paymentMode === "production") {
        return tx.networkScope === "mainnet";
      }
      if (paymentMode === "devnet") {
        return tx.networkScope === "devnet" || tx.kind === "convert";
      }
      return tx.networkScope === "demo" || (tx.isSimulated && tx.kind !== "convert");
    });
  }, [records, paymentMode]);

  // Search across immutable recipient name, private nickname, private note, amounts, and ref
  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return railRecords;
    return railRecords.filter((tx) => {
      const { nickname } = getTxDisplayNickname(tx);
      const note = annotations.notesByTxId[tx.id] ?? "";
      return (
        tx.providerRecipientName.toLowerCase().includes(q) ||
        (nickname?.toLowerCase().includes(q) ?? false) ||
        note.toLowerCase().includes(q) ||
        tx.amountThb.toFixed(2).includes(q) ||
        tx.amountUsd.toFixed(2).includes(q) ||
        tx.ref.toLowerCase().includes(q)
      );
    });
  }, [railRecords, searchQuery, annotations, getTxDisplayNickname]);

  const savedRulesList = Object.entries(annotations.rememberedRules);

  return (
    <MobileAppShell activeConcept="d">
      <div id="bf-hybrid-qr-file-tmp" className="hidden" />

      {/* 1. HOME & SMART ACTIVITY TABS */}
      {flow.name === "tabs" && (
        <>
          <header className="flex shrink-0 items-center justify-between px-5 pt-4 pb-2">
            <span className="text-xl font-extrabold tracking-tight text-[#111111]">
              bahtflow.
            </span>
            <button
              type="button"
              aria-label="Account & Funds"
              onClick={() => setFlow({ name: "manage_funds" })}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#111111] ring-1 ring-black/8 transition active:scale-95"
            >
              <User className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-5 pt-2 pb-24">
            {tab === "home" ? (
              <div className="bf-fade-slide space-y-5">
                {/* Dark Balance Card */}
                <div className="rounded-[26px] bg-[#141414] p-5 text-white shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-white/65">
                      {paymentMode === "production"
                        ? "Spendable USDC"
                        : paymentMode === "devnet"
                          ? "Spendable Devnet USDC"
                          : "Available balance"}
                    </p>
                    {paymentMode !== "demo" && (
                      <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-bold text-[#FFDD00]">
                        {paymentMode === "production" ? "Solana Mainnet" : "Solana Devnet"}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[44px] font-extrabold leading-none tracking-tight tabular-nums">
                    {!sessionReady
                      ? "$—"
                      : `$${(paymentMode === "production"
                          ? (mainnetBalances?.usdc ?? 0)
                          : paymentMode === "devnet"
                            ? spendableDevnetUsdc
                            : animatedBal
                        ).toFixed(2)}`}
                  </p>
                  <p className="mt-1.5 text-xs tabular-nums text-white/60">
                    {!sessionReady
                      ? "Syncing balance..."
                      : `≈ ฿${(
                          (paymentMode === "production"
                            ? (mainnetBalances?.usdc ?? 0)
                            : paymentMode === "devnet"
                              ? spendableDevnetUsdc
                              : animatedBal) *
                          FX_THB_PER_USD
                        ).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`}
                  </p>
                  {sessionReady && paymentMode === "production" && (() => {
                    const otherTokensEstUsd = (mainnetBalances?.assets ?? []).reduce(
                      (sum, a) => sum + (a.eligible && typeof a.estimatedUsdcValue === "number" ? a.estimatedUsdcValue : 0),
                      0
                    );
                    if (otherTokensEstUsd <= 0.01) return null;
                    return (
                      <p className="mt-1 text-[11px] tabular-nums text-white/75">
                        Other Mainnet tokens (not spendable yet): ~${otherTokensEstUsd.toFixed(2)}
                      </p>
                    );
                  })()}

                  <div className="mt-5 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setFlow(
                          paymentMode === "demo"
                            ? { name: "add_money" }
                            : { name: "receive_crypto", step: "asset" }
                        )
                      }
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full bg-[#FFDD00] py-2.5 text-xs font-bold text-[#111111] transition active:scale-95"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                      {paymentMode === "demo" ? "Add money" : "Receive USDC"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlow({ name: "manage_funds" })}
                      className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-[#262626] py-2.5 text-xs font-semibold text-white transition hover:bg-[#323232] active:scale-95"
                    >
                      Manage funds
                    </button>
                  </div>
                </div>

                {/* Recent Activity */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-extrabold text-[#111111]">Activity</h2>
                    <button
                      type="button"
                      onClick={() => setTab("activity")}
                      className="inline-flex min-h-[36px] items-center px-2 text-xs font-semibold text-[#6B7280] hover:text-[#111111]"
                    >
                      View all ›
                    </button>
                  </div>

                  <div className="space-y-1">
                    {railRecords.length === 0 ? (
                      <p className="rounded-2xl bg-white/70 px-4 py-4 text-center text-xs text-[#6B7280] ring-1 ring-black/6">
                        No {paymentMode === "production" ? "Mainnet" : paymentMode === "devnet" ? "Devnet" : "Demo"} activity yet.
                      </p>
                    ) : (
                      railRecords.slice(0, 4).map((tx) => {
                      const { nickname } = getTxDisplayNickname(tx);
                      const note = annotations.notesByTxId[tx.id];
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => setFlow({ name: "receipt", txId: tx.id })}
                          className="flex w-full items-center justify-between rounded-2xl px-1 py-2.5 text-left transition hover:bg-black/[0.03] active:scale-[0.99]"
                        >
                          <div className="flex min-w-0 items-center gap-3 pr-2">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-lg ring-1 ring-black/6">
                              {tx.emoji}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-[#111111]">
                                {nickname || tx.providerRecipientName}
                              </p>
                              <p className="truncate text-xs text-[#6B7280]">
                                {nickname ? `${tx.providerRecipientName} · ` : ""}
                                {tx.time}
                              </p>
                              {note && (
                                <p className="truncate text-[11px] text-[#9CA3AF]">Note: {note}</p>
                              )}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 text-sm font-bold tabular-nums ${
                              tx.kind === "convert"
                                ? "text-[#6B7280]"
                                : tx.kind === "pay"
                                  ? "text-[#111111]"
                                  : "text-[#10B981]"
                            }`}
                          >
                            {tx.kind === "convert"
                              ? "Dry-run"
                              : tx.kind === "pay"
                                ? `-฿${tx.amountThb.toFixed(2)}`
                                : `+$${tx.amountUsd.toFixed(2)}`}
                          </span>
                        </button>
                      );
                    })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* SEARCHABLE SMART ACTIVITY TAB */
              <div className="bf-fade-slide space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-[#111111]">Activity</h2>
                  <span className="text-[11px] text-[#9CA3AF]">Session-isolated</span>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, nickname, note, amount, or ref"
                    className="w-full rounded-2xl bg-white py-2.5 pr-9 pl-10 text-xs text-[#111111] ring-1 ring-black/8 placeholder:text-[#9CA3AF] focus:ring-2 focus:ring-[#111111] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery("")}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-[#9CA3AF] hover:text-[#111111]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {filteredRecords.length === 0 ? (
                  <div className="rounded-2xl bg-white p-6 text-center text-xs text-[#6B7280] ring-1 ring-black/6">
                    No matching transactions.
                  </div>
                ) : (
                  <div className="divide-y divide-black/6 rounded-2xl bg-white px-4 ring-1 ring-black/6">
                    {filteredRecords.map((tx) => {
                      const { nickname } = getTxDisplayNickname(tx);
                      const note = annotations.notesByTxId[tx.id];
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() =>
                            setFlow({ name: "receipt", txId: tx.id, returnTo: "activity" })
                          }
                          className="flex w-full items-center justify-between py-3.5 text-left"
                        >
                          <div className="flex min-w-0 items-center gap-3 pr-2">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] text-base">
                              {tx.emoji}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-[#111111]">
                                {nickname || tx.providerRecipientName}
                              </p>
                              <p className="truncate text-[11px] text-[#6B7280]">
                                {nickname ? `${tx.providerRecipientName} · ` : ""}
                                {tx.time} · {tx.ref}
                              </p>
                              {note && (
                                <p className="truncate text-[11px] text-[#9CA3AF]">Note: {note}</p>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p
                              className={`text-sm font-bold ${
                                tx.kind === "convert"
                                  ? "text-[#6B7280]"
                                  : tx.kind === "pay"
                                    ? "text-[#111111]"
                                    : "text-[#10B981]"
                              }`}
                            >
                              {tx.kind === "convert"
                                ? "Dry-run"
                                : tx.kind === "pay"
                                  ? `-฿${tx.amountThb.toFixed(2)}`
                                  : `+$${tx.amountUsd.toFixed(2)}`}
                            </p>
                            <p className="text-[11px] text-[#9CA3AF]">
                              {tx.kind === "convert"
                                ? "Mainnet Sim"
                                : `$${tx.amountUsd.toFixed(2)} USD`}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <nav className="relative z-20 flex shrink-0 items-center justify-around border-t border-black/8 bg-white px-4 pt-2 pb-3">
            <button
              type="button"
              onClick={() => setTab("home")}
              className={`flex w-20 flex-col items-center gap-1 text-[11px] font-semibold transition active:scale-95 ${
                tab === "home" ? "text-[#111111]" : "text-[#9CA3AF]"
              }`}
            >
              <Home className="h-5 w-5" />
              Home
            </button>

            <button
              type="button"
              onClick={() => setFlow({ name: "scan" })}
              className="-mt-7 flex flex-col items-center gap-1 transition active:scale-95"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FFDD00] text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.5)] ring-4 ring-[#FAF9F2]">
                <QrCode className="h-6 w-6 stroke-[2.2]" />
              </span>
              <span className="text-[11px] font-extrabold text-[#111111]">Scan &amp; Pay</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("activity")}
              className={`flex w-20 flex-col items-center gap-1 text-[11px] font-semibold transition active:scale-95 ${
                tab === "activity" ? "text-[#111111]" : "text-[#9CA3AF]"
              }`}
            >
              <List className="h-5 w-5" />
              Activity
            </button>
          </nav>
        </>
      )}

      {/* 2. SCAN QR */}
      {flow.name === "scan" && (
        <div className="bf-fade-slide flex flex-1 flex-col justify-between bg-[#111111] text-white">
          <div className="flex items-center justify-between px-5 pt-4 pb-2">
            <button
              type="button"
              aria-label="Back"
              onClick={() => setFlow({ name: "tabs" })}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white active:scale-90"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold">Scan PromptPay QR</span>
            <button
              type="button"
              aria-label="Flashlight"
              disabled={!cameraActive}
              title={cameraActive ? "Toggle flashlight" : "Flashlight requires active camera"}
              onClick={() => setFlashOn((v) => !v)}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-90 disabled:opacity-35 ${
                flashOn ? "bg-[#FFDD00] text-[#111111]" : "bg-white/12 text-white"
              }`}
            >
              <Flashlight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center px-6">
            <div className="relative flex h-60 w-60 items-center justify-center overflow-hidden rounded-3xl">
              <div id="bf-hybrid-qr-reader" className="h-full w-full" />
              <span className="pointer-events-none absolute top-0 left-0 h-8 w-8 rounded-tl-2xl border-t-[3px] border-l-[3px] border-[#FFDD00]" />
              <span className="pointer-events-none absolute top-0 right-0 h-8 w-8 rounded-tr-2xl border-t-[3px] border-r-[3px] border-[#FFDD00]" />
              <span className="pointer-events-none absolute bottom-0 left-0 h-8 w-8 rounded-bl-2xl border-b-[3px] border-l-[3px] border-[#FFDD00]" />
              <span className="pointer-events-none absolute bottom-0 right-0 h-8 w-8 rounded-br-2xl border-b-[3px] border-r-[3px] border-[#FFDD00]" />
              <div className="bf-scan-beam pointer-events-none absolute inset-x-4 top-0 h-0.5 rounded-full bg-[#FFDD00]" />

              {!cameraActive && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 px-4 text-center">
                  <Camera className="h-8 w-8 text-white/60" />
                  <p className="text-xs text-white/75">
                    {cameraError || "Starting camera..."}
                  </p>
                </div>
              )}
            </div>
            <p className="mt-4 text-xs text-white/75">
              Point at any Thai PromptPay merchant or personal QR
            </p>
          </div>

          <div className="rounded-t-[28px] bg-[#FAF9F2] px-5 pt-4 pb-5 text-[#111111] space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                Try a sample QR
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowQrPaste((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold ring-1 ring-black/10 active:scale-95"
                >
                  Paste QR
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold ring-1 ring-black/10 active:scale-95"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Upload photo
                </button>
              </div>
            </div>

            {showQrPaste && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={manualQrText}
                  onChange={(e) => setManualQrText(e.target.value)}
                  placeholder="Paste PromptPay QR payload (000201...)"
                  className="w-full rounded-2xl bg-white px-3 py-2 text-xs ring-1 ring-black/10 outline-none"
                />
                <button
                  type="button"
                  disabled={!manualQrText.trim()}
                  onClick={() => routeFromParsedQr(manualQrText.trim())}
                  className="shrink-0 rounded-2xl bg-[#111111] px-3.5 py-2 text-xs font-bold text-[#FFDD00] disabled:opacity-40"
                >
                  Go
                </button>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {samples.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSamplePick(s)}
                  className="rounded-2xl bg-white p-3 text-left ring-1 ring-black/8 transition active:scale-95"
                >
                  <span className="text-lg">{s.emoji}</span>
                  <p className="mt-1 truncate text-xs font-bold">
                    {s.id === "mango" ? "Tag 29 Stall" : s.label.split(" ")[0]}
                  </p>
                  <p className="text-[10px] text-[#6B7280]">{s.sub}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. AMOUNT ENTRY */}
      {flow.name === "amount" && (() => {
        const match = matchRememberedNickname({
          identity: flow.identity,
          rules: annotations.rememberedRules,
        });
        return (
          <div className="bf-fade-slide flex flex-1 flex-col justify-between px-5 pt-4 pb-5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Back"
                onClick={() => setFlow({ name: "scan" })}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white ring-1 ring-black/8 active:scale-90"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="text-center">
                <p className="text-[11px] text-[#6B7280]">Paying</p>
                <p className="text-xs font-bold">
                  {flow.emoji} {match.nickname || flow.identity.providerRecipientName}
                </p>
                {match.nickname && (
                  <p className="text-[10px] text-[#9CA3AF]">
                    Official: {flow.identity.providerRecipientName}
                  </p>
                )}
              </div>
              <div className="w-9" />
            </div>

            <div className="flex flex-1 flex-col items-center justify-center">
              <p className="text-[52px] font-extrabold leading-none tracking-tight tabular-nums text-[#111111]">
                ฿{numStr}
              </p>
              <p className="mt-2 text-xs font-medium tabular-nums text-[#6B7280]">
                ≈ ${(numericThb / FX_THB_PER_USD).toFixed(2)} USD before fee
              </p>
              <div className="mt-4 flex gap-2">
                {PRESET_THB.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setNumStr(String(p))}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold tabular-nums transition active:scale-95 ${
                      numericThb === p
                        ? "bg-[#111111] text-[#FFDD00]"
                        : "bg-white text-[#111111] ring-1 ring-black/8"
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
                    className="flex h-12 items-center justify-center rounded-2xl text-2xl font-bold tabular-nums transition active:scale-90 active:bg-black/5"
                  >
                    {k === "del" ? <Delete className="h-5 w-5" /> : k}
                  </button>
                ))}
              </div>

              {(paymentMode === "devnet" || paymentMode === "production") &&
                numericThb > 0 &&
                (numericThb < 30 ||
                  numericThb > (paymentMode === "production" ? productionReadiness.maxPilotThb : 10000)) && (
                  <p className="text-center text-[11px] font-medium text-rose-700">
                    {numericThb < 30
                      ? `Minimum payment in ${paymentMode === "production" ? "Production" : "Testnet"} is ฿30.`
                      : `Maximum payment in ${paymentMode === "production" ? "Founder Pilot" : "Testnet"} is ฿${paymentMode === "production" ? productionReadiness.maxPilotThb : 10000}.`}
                  </p>
                )}

              <button
                type="button"
                disabled={
                  numericThb <= 0 ||
                  (paymentMode === "devnet" && (numericThb < 30 || numericThb > 10000)) ||
                  (paymentMode === "production" &&
                    (numericThb < 30 || numericThb > productionReadiness.maxPilotThb))
                }
                onClick={() =>
                  setFlow({
                    name: "confirm",
                    identity: flow.identity,
                    emoji: flow.emoji,
                    rawQr: flow.rawQr,
                    parsed: flow.parsed,
                    amountThb: numericThb,
                  })
                }
                className="w-full rounded-full bg-[#FFDD00] py-4 text-sm font-extrabold text-[#111111] shadow-[0_6px_18px_rgba(255,221,0,0.4)] transition active:scale-[0.98] disabled:opacity-40"
              >
                Continue
              </button>
            </div>
          </div>
        );
      })()}

      {/* 4. REVIEW & CONFIRM */}
      {flow.name === "confirm" && (() => {
        const isDevnet = paymentMode === "devnet";
        const isProd = paymentMode === "production";
        const isLiveCrypto = isDevnet || isProd;
        const estGasUsdc = isProd ? 0.11 : 0.002;
        const baseUsd = flow.amountThb / FX_THB_PER_USD;
        const feeUsd = isLiveCrypto
          ? liveQuote?.feeUsd ?? 0
          : Number((baseUsd * SERVICE_FEE_RATE).toFixed(2));
        const totalUsd = isLiveCrypto
          ? liveQuote?.settlementAmount ?? Number((baseUsd + feeUsd).toFixed(2))
          : Number((baseUsd + feeUsd).toFixed(2));
        const available = isProd
          ? (mainnetBalances?.usdc ?? 0)
          : isDevnet
            ? spendableDevnetUsdc
            : balanceUsd;
        const insufficient = isLiveCrypto
          ? Boolean(liveQuote && liveQuote.settlementAmount > available)
          : totalUsd > available;
        const canAutoCoverShortfall =
          autoConvert.enabled || (isProd && (mainnetBalances?.sol ?? 0) >= 0.005);
        const shortfallAssetSymbol = autoConvert.enabled ? autoConvert.asset : "SOL";
        const quoteSecondsLeft = liveQuote
          ? Math.max(0, Math.ceil((liveQuote.expiresAtMs - quoteNowMs) / 1000))
          : null;
        const quoteExpired = isLiveCrypto && liveQuote !== null && quoteSecondsLeft === 0;
        const match = matchRememberedNickname({
          identity: flow.identity,
          rules: annotations.rememberedRules,
        });

        return (
          <div className="bf-fade-slide flex flex-1 flex-col justify-between px-5 pt-4 pb-5">
            <div className="space-y-4">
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
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white ring-1 ring-black/8 active:scale-90"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-bold">Review &amp; Confirm</span>
                <div className="w-9" />
              </div>

              {match.identityChanged && (
                <div className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 ring-1 ring-amber-300/60">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Registered recipient changed from <strong>{match.previousOfficialName}</strong>{" "}
                    to <strong>{flow.identity.providerRecipientName}</strong>. Saved nickname was
                    not applied.
                  </span>
                </div>
              )}

              <div className="rounded-3xl bg-white p-5 ring-1 ring-black/8 space-y-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] text-xl">
                    {flow.emoji}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-[#6B7280]">Paying via PromptPay</p>
                    <p className="truncate text-base font-extrabold text-[#111111]">
                      {match.nickname || liveQuote?.beneficiaryName || flow.identity.providerRecipientName}
                    </p>
                    {match.nickname && (
                      <p className="truncate text-[11px] text-[#6B7280]">
                        Official: {liveQuote?.beneficiaryName || flow.identity.providerRecipientName}
                      </p>
                    )}
                    <p className="truncate font-mono text-[10px] text-[#9CA3AF]">
                      {flow.identity.identifierLabel}
                    </p>
                    {!liveQuote?.beneficiaryName && !flow.parsed.merchantName && (
                        <p className="text-[10px] text-[#6B7280]">
                          Personal PromptPay ID · bank confirms name on settlement
                        </p>
                      )}
                  </div>
                </div>

                <div className="border-t border-black/6 pt-4">
                  <p className="text-xs text-[#6B7280]">Merchant receives</p>
                  <p className="mt-0.5 text-4xl font-extrabold tracking-tight tabular-nums text-[#111111]">
                    ฿{flow.amountThb.toFixed(2)}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-black/6 rounded-3xl bg-white px-5 py-1 text-xs ring-1 ring-black/8">
                <div className="flex justify-between py-3">
                  <span className="text-[#6B7280]">Exchange rate</span>
                  <span className="font-semibold tabular-nums">
                    1 USD = ฿{(isLiveCrypto && liveQuote ? liveQuote.fxRate : FX_THB_PER_USD).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[#6B7280]">Converted amount</span>
                  <span className="font-semibold tabular-nums">
                    {isLiveCrypto && quoteLoading
                      ? "Calculating..."
                      : isLiveCrypto && liveQuote
                        ? `${(liveQuote.settlementBaseUsd ?? Math.max(0, liveQuote.settlementAmount - liveQuote.feeUsd)).toFixed(4)} USDC`
                        : `$${baseUsd.toFixed(2)} USD`}
                  </span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[#6B7280]">
                    {isLiveCrypto ? "Provider & FX fee" : "Service fee (1.5%)"}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {isLiveCrypto ? `${feeUsd.toFixed(4)} USDC` : `$${feeUsd.toFixed(2)} USD`}
                  </span>
                </div>
                {isLiveCrypto && (() => {
                  const usesDirectSol = isProd && (mainnetBalances?.sol ?? 0) >= 0.003;
                  return (
                    <div className="flex justify-between py-3">
                      <span className="text-[#6B7280]">
                        {usesDirectSol ? "Est. network fee (Direct SOL)" : "Est. network fee (0 SOL)"}
                      </span>
                      <span className="font-semibold tabular-nums text-[#111111]">
                        {usesDirectSol ? "0.000005 SOL" : `~${estGasUsdc.toFixed(4)} USDC`}
                      </span>
                    </div>
                  );
                })()}
                <div className="flex justify-between py-3.5 text-sm">
                  <span className="font-bold text-[#111111]">Total you pay</span>
                  <span className="font-extrabold tabular-nums text-[#111111]">
                    {isLiveCrypto
                      ? isProd && (mainnetBalances?.sol ?? 0) >= 0.003
                        ? `${totalUsd.toFixed(4)} USDC`
                        : `${(totalUsd + estGasUsdc).toFixed(4)} USDC`
                      : `$${totalUsd.toFixed(2)} USD`}
                  </span>
                </div>
                {isLiveCrypto && liveQuote && (
                  <div className="py-2.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[#6B7280]">
                        {quoteExpired ? "Rate expired" : `Rate locked for ${quoteSecondsLeft}s`}
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setShowPaymentDetails((v) => !v)}
                          className="font-semibold text-[#6B7280] underline"
                        >
                          {showPaymentDetails ? "Hide details" : "Payment details"}
                        </button>
                        <button
                          type="button"
                          onClick={() => fetchLiveGaianQuote(flow.rawQr, flow.amountThb, paymentMode)}
                          className="font-bold text-[#111111] underline"
                        >
                          Refresh
                        </button>
                      </div>
                    </div>
                    {showPaymentDetails && (
                      <div className="mt-2 space-y-1 rounded-2xl bg-[#FAF9F2] p-2.5 text-[10px] text-[#4B5563]">
                        <div className="flex justify-between">
                          <span>Settlement partner</span>
                          <span className="font-semibold">
                            {isProd ? "Gaian Production" : "Gaian Sandbox"}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Gas method (auto)</span>
                          <span className="font-semibold">
                            {isProd
                              ? (mainnetBalances?.sol ?? 0) >= 0.003
                                ? "Direct SOL (cheapest: 0.000005 SOL)"
                                : "Candide Kora Mainnet (0 SOL)"
                              : "Candide Kora (0 SOL)"}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Network</span>
                          <span className="font-semibold">
                            {isProd ? "Solana Mainnet" : "Solana Devnet"}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {(quoteError || confirmError || autoConvertError) && (
                <p className="rounded-2xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
                  {confirmError || autoConvertError || quoteError}
                </p>
              )}

              {confirmNotice && (
                <p className="rounded-2xl bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950 ring-1 ring-amber-300/60">
                  {confirmNotice}
                </p>
              )}

              {isProd && !productionReadiness.productionEnabled && (
                <p className="rounded-2xl bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950 ring-1 ring-amber-300/60">
                  Production payments are locked by server kill-switch (
                  <span className="font-mono">PRODUCTION_PAYMENTS_ENABLED=false</span>). Quote shown
                  is a non-settling Mainnet preview.
                </p>
              )}

              {insufficient && canAutoCoverShortfall && (
                <div className="rounded-2xl bg-amber-50 px-4 py-3 text-xs text-amber-950 ring-1 ring-amber-300/60 space-y-1.5">
                  <div className="flex items-center justify-between font-bold">
                    <span>Cover shortfall with {shortfallAssetSymbol} (DFlow)</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold">
                      {isProd && productionReadiness.productionEnabled
                        ? "Mainnet Live"
                        : "Convert & Pay"}
                    </span>
                  </div>
                  <p className="text-[11px]">
                    Using {available.toFixed(4)} USDC first · Converting{" "}
                    <strong>{(totalUsd - available).toFixed(4)} USDC</strong> shortfall
                  </p>
                  {autoConvertLoading ? (
                    <p className="text-[11px] text-amber-800">Calculating conversion...</p>
                  ) : autoConvertQuote ? (
                    <div className="space-y-1 text-[11px]">
                      <p>
                        Convert{" "}
                        <strong>
                          {autoConvertQuote.inputAmountUi.toFixed(4)} {autoConvertQuote.inputSymbol}
                        </strong>{" "}
                        → est. <strong>{autoConvertQuote.estimatedUsdc.toFixed(4)} USDC</strong>
                      </p>
                      {isProd && (
                        <div className="mt-1.5 space-y-0.5 rounded-xl bg-white/75 p-2 text-[10px] text-amber-950">
                          <div className="flex justify-between">
                            <span>Swap + Pay network fees</span>
                            <span className="font-semibold tabular-nums">
                              {(mainnetBalances?.sol ?? 0) >= 0.003
                                ? "0.000010 SOL (+0.002039 if new ATA)"
                                : "~0.11 USDC (0 SOL)"}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>Expected remaining</span>
                            <span className="font-semibold tabular-nums">
                              ~
                              {Math.max(
                                0,
                                (mainnetBalances?.sol ?? 0) -
                                  (autoConvertQuote.inputSymbol === "SOL"
                                    ? autoConvertQuote.inputAmountUi
                                    : 0) -
                                  0.00001
                              ).toFixed(4)}{" "}
                              SOL · ~
                              {Math.max(
                                0,
                                available + autoConvertQuote.estimatedUsdc - totalUsd
                              ).toFixed(4)}{" "}
                              USDC
                            </span>
                          </div>
                          <p className="pt-0.5 text-[9.5px] text-amber-900">
                            Requires 2 wallet approvals: (1) DFlow swap, (2) USDC PromptPay transfer.
                          </p>
                        </div>
                      )}
                      {showPaymentDetails && (
                        <p className="text-[10px] text-amber-800">
                          Min received: {autoConvertQuote.minExpectedUsdc.toFixed(4)} USDC · Max slippage:{" "}
                          {(autoConvertQuote.slippageBps / 100).toFixed(2)}% · Route:{" "}
                          {autoConvertQuote.routeSummary}
                        </p>
                      )}
                    </div>
                  ) : null}
                </div>
              )}

              {insufficient && !canAutoCoverShortfall && (
                <div className="rounded-2xl bg-rose-50 px-4 py-3 text-xs text-rose-700 space-y-2">
                  <p className="font-medium">
                    Not enough {isProd ? "Mainnet USDC" : isDevnet ? "Devnet USDC" : "balance"} (
                    {available.toFixed(2)} {isLiveCrypto ? "USDC" : "USD"} available).{" "}
                    {isLiveCrypto
                      ? `Receive ${isProd ? "Mainnet" : "Devnet"} USDC first.`
                      : "Add money or enable Auto Convert."}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFlow(isLiveCrypto ? { name: "receive_crypto", step: "asset" } : { name: "add_money" })
                      }
                      className="min-h-[38px] rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-[#111111] ring-1 ring-black/10"
                    >
                      {isLiveCrypto ? "Receive USDC" : "Add money"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlow({ name: "manage_funds" })}
                      className="min-h-[38px] rounded-full bg-[#111111] px-3.5 py-1.5 text-[11px] font-bold text-[#FFDD00]"
                    >
                      Auto Convert settings
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              {insufficient && canAutoCoverShortfall && autoConvertQuote ? (() => {
                const matchedSource = mainnetBalances?.assets.find(
                  (a) => a.mint === autoConvertQuote.inputMint || a.symbol === autoConvertQuote.inputSymbol
                );
                const sourceAvailable =
                  matchedSource?.balanceUi ??
                  (autoConvertQuote.inputSymbol === "SOL" ? mainnetBalances?.sol ?? 0 : 0);
                const missingSource = sourceAvailable < autoConvertQuote.inputAmountUi;
                return (
                  <div className="space-y-1.5">
                    {missingSource && (
                      <p className="text-center text-[11px] font-medium text-rose-700">
                        Insufficient {autoConvertQuote.inputSymbol} ({sourceAvailable.toFixed(4)} available, need{" "}
                        {autoConvertQuote.inputAmountUi.toFixed(4)}).
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={
                        autoConvertLoading ||
                        Boolean(autoConvertError) ||
                        missingSource ||
                        (isProd && !productionReadiness.productionEnabled)
                      }
                      onClick={() =>
                        authorizeAutoConvertAndPay({
                          identity: flow.identity,
                          emoji: flow.emoji,
                          rawQr: flow.rawQr,
                          amountThb: flow.amountThb,
                        })
                      }
                      className="w-full rounded-full bg-[#111111] py-4 text-sm font-extrabold text-[#FFDD00] shadow-[0_6px_20px_rgba(0,0,0,0.2)] transition active:scale-[0.98] disabled:opacity-40"
                    >
                      {isProd && !productionReadiness.productionEnabled
                        ? "Production Payments Disabled"
                        : `Authorize Convert (${autoConvertQuote.inputAmountUi.toFixed(4)} ${autoConvertQuote.inputSymbol}) & Pay ฿${flow.amountThb.toFixed(2)}`}
                    </button>
                  </div>
                );
              })() : (
                <button
                  type="button"
                  disabled={
                    insufficient ||
                    (isLiveCrypto && (quoteLoading || !liveQuote || quoteExpired)) ||
                    (isProd && !productionReadiness.productionEnabled)
                  }
                  onClick={() =>
                    isLiveCrypto
                      ? submitDevnetPayment({
                          identity: flow.identity,
                          emoji: flow.emoji,
                          rawQr: flow.rawQr,
                          amountThb: flow.amountThb,
                        })
                      : submitPayment({
                          identity: flow.identity,
                          emoji: flow.emoji,
                          amountThb: flow.amountThb,
                        })
                  }
                  className="w-full rounded-full bg-[#FFDD00] py-4 text-base font-extrabold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.4)] transition active:scale-[0.98] disabled:opacity-40"
                >
                  {isProd
                    ? productionReadiness.productionEnabled
                      ? `Sign & Pay ฿${flow.amountThb.toFixed(2)} (Mainnet)`
                      : "Production Payments Disabled"
                    : isDevnet
                      ? `Sign & Pay ฿${flow.amountThb.toFixed(2)}`
                      : `Pay ฿${flow.amountThb.toFixed(2)}`}
                </button>
              )}
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#6B7280]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
                <span>
                  {isDevnet
                    ? "Verified Thai PromptPay QR · Testnet"
                    : "Verified Thai PromptPay QR · Instant settlement"}
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 5. PROCESSING */}
      {flow.name === "processing" && (
        <div className="bf-fade-slide flex flex-1 flex-col items-center justify-center px-6 text-center space-y-5">
          <div className="relative flex h-20 w-20 items-center justify-center">
            <span className="absolute inset-0 rounded-full border-4 border-black/10" />
            <span className="absolute inset-0 animate-spin rounded-full border-4 border-transparent border-t-[#111111]" />
            <QrCode className="h-7 w-7 text-[#111111]" />
          </div>
          <div className="space-y-1.5">
            <p className="text-lg font-extrabold text-[#111111]">
              Paying ฿{flow.amountThb.toFixed(2)}
            </p>
            <p className="text-sm font-medium text-[#4B5563]">to {flow.displayLabel}</p>
            <p className="mx-auto max-w-[260px] pt-2 text-xs text-[#6B7280]">
              {paymentMode === "devnet"
                ? processingStatusText
                : "Confirming PromptPay settlement. Please wait — do not go back or resubmit."}
            </p>
          </div>
        </div>
      )}

      {/* 6. OFFICIAL RECEIPT + SEPARATE PRIVATE NOTES & NICKNAME */}
      {flow.name === "receipt" && activeReceiptTx && (() => {
        const { nickname: activeNick, identityChanged } = getTxDisplayNickname(activeReceiptTx);
        const currentNote = annotations.notesByTxId[activeReceiptTx.id] ?? "";
        const hasRememberedRule = Boolean(
          activeReceiptTx.matchKey && annotations.rememberedRules[activeReceiptTx.matchKey]
        );

        return (
          <div className="bf-fade-slide flex flex-1 flex-col justify-between overflow-y-auto px-5 pt-4 pb-5">
            <div className="space-y-3">
              {!flow.fromPayment && (
                <div className="flex items-center justify-between pb-1">
                  <button
                    type="button"
                    aria-label="Back"
                    onClick={() => {
                      if (flow.returnTo === "activity") setTab("activity");
                      setFlow({ name: "tabs" });
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white ring-1 ring-black/8 active:scale-90"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <span className="text-sm font-bold">Transaction Details</span>
                  <div className="w-9" />
                </div>
              )}

              {/* IMMUTABLE OFFICIAL RECEIPT CARD */}
              <div className="rounded-3xl bg-white p-5 text-center ring-1 ring-black/8 shadow-[0_10px_30px_rgba(0,0,0,0.05)] space-y-3.5">
                {flow.fromPayment && <AnimatedPaidCheck />}
                <div className="space-y-1">
                  <div className="flex items-center justify-center gap-2">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#10B981]">
                      {activeReceiptTx.status}
                    </p>
                    {!activeReceiptTx.isSimulated || activeReceiptTx.onChainTxSig ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">
                        {activeReceiptTx.networkScope === "mainnet"
                          ? "Mainnet · Production Receipt"
                          : "Testnet · Sandbox Receipt"}
                      </span>
                    ) : (
                      <span className="rounded-full bg-black/6 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#6B7280]">
                        Simulated Preview
                      </span>
                    )}
                  </div>
                  <p className="text-4xl font-extrabold tracking-tight tabular-nums text-[#111111]">
                    {activeReceiptTx.kind === "convert"
                      ? "Dry-run"
                      : activeReceiptTx.kind === "pay"
                        ? `฿${activeReceiptTx.amountThb.toFixed(2)}`
                        : `+$${activeReceiptTx.amountUsd.toFixed(2)}`}
                  </p>
                  {activeNick && (
                    <p className="text-sm font-bold text-[#111111]">{activeNick}</p>
                  )}
                </div>

                <div className="divide-y divide-black/6 border-t border-black/6 pt-1 text-left text-xs">
                  <div className="flex justify-between gap-2 py-2.5">
                    <span className="text-[#6B7280]">
                      {activeReceiptTx.kind === "convert" ? "Swap route" : "Official recipient"}
                    </span>
                    <span className="text-right font-semibold text-[#111111]">
                      {activeReceiptTx.providerRecipientName}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 py-2.5">
                    <span className="text-[#6B7280]">
                      {activeReceiptTx.kind === "convert" ? "Tx details" : "Recipient ID"}
                    </span>
                    <span className="text-right font-mono text-[11px] text-[#4B5563]">
                      {activeReceiptTx.identifierLabel}
                    </span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Service fee</span>
                    <span className="font-medium tabular-nums">
                      ${activeReceiptTx.feeUsd.toFixed(2)} USD
                    </span>
                  </div>
                  {typeof activeReceiptTx.networkFeeUsdc === "number" && (
                    <div className="flex justify-between py-2.5">
                      <span className="text-[#6B7280]">Network fee (0 SOL)</span>
                      <span className="font-medium tabular-nums">
                        {activeReceiptTx.networkFeeUsdc.toFixed(6)} USDC
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">
                      {typeof activeReceiptTx.networkFeeUsdc === "number" ? "Total deducted" : "Total"}
                    </span>
                    <span className="font-bold tabular-nums">
                      {typeof activeReceiptTx.networkFeeUsdc === "number"
                        ? `${(activeReceiptTx.amountUsd + activeReceiptTx.networkFeeUsdc).toFixed(6)} USDC`
                        : `$${activeReceiptTx.amountUsd.toFixed(2)} USD`}
                    </span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Time</span>
                    <span className="font-medium">{activeReceiptTx.time}</span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Reference</span>
                    <span className="font-mono font-semibold">{activeReceiptTx.ref}</span>
                  </div>
                  {activeReceiptTx.onChainTxSig && (
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-[#6B7280]">Solana Devnet Tx</span>
                      <a
                        href={`https://solscan.io/tx/${activeReceiptTx.onChainTxSig}?cluster=devnet`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#111111] underline"
                      >
                        {activeReceiptTx.onChainTxSig.slice(0, 8)}...
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* SEPARATE PRIVATE NOTES & NICKNAME CARD */}
              {activeReceiptTx.kind === "pay" && (
                <div className="rounded-3xl bg-white p-4 ring-1 ring-black/8 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                      <Lock className="h-3.5 w-3.5 text-[#6B7280]" />
                      <span>Private Notes &amp; Nickname</span>
                    </div>
                    {!editorExpanded && (
                      <button
                        type="button"
                        onClick={() => setEditorExpanded(true)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#111111]"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                    )}
                  </div>

                  {identityChanged && (
                    <p className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                      Registered recipient name changed for this PromptPay ID. Previous nickname was
                      not auto-applied.
                    </p>
                  )}

                  {!editorExpanded ? (
                    <p className="text-xs text-[#6B7280]">
                      {currentNote || activeNick
                        ? `${activeNick ? `Nickname: ${activeNick}` : ""}${
                            activeNick && currentNote ? " · " : ""
                          }${currentNote}`
                        : "Only visible to you. Not included on official receipts."}
                    </p>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <p className="text-[11px] text-[#6B7280]">
                        Only visible to you — never changes the official receipt or shared details.
                      </p>

                      <div className="space-y-1">
                        <label className="font-semibold text-[#4B5563]">
                          Shop / recipient nickname
                        </label>
                        <input
                          type="text"
                          value={editNickname}
                          onChange={(e) => setEditNickname(e.target.value)}
                          placeholder="e.g. Silom Fruit Stall"
                          className="w-full rounded-xl bg-[#FAF9F2] px-3 py-2 text-xs text-[#111111] ring-1 ring-black/8 focus:ring-2 focus:ring-[#111111] focus:outline-none"
                        />
                      </div>

                      {activeReceiptTx.rememberEligible ? (
                        <label className="flex items-start gap-2 rounded-xl bg-[#FAF9F2] p-2.5 text-[11px] text-[#4B5563]">
                          <input
                            type="checkbox"
                            checked={editRemember}
                            onChange={(e) => setEditRemember(e.target.checked)}
                            className="mt-0.5 h-3.5 w-3.5 accent-[#111111]"
                          />
                          <span>
                            <strong>Remember this recipient</strong> — reuse this nickname on future
                            payments matching{" "}
                            <span className="font-mono">{activeReceiptTx.identifierLabel}</span>.
                          </span>
                        </label>
                      ) : (
                        <p className="rounded-xl bg-[#FAF9F2] p-2.5 text-[11px] text-[#6B7280]">
                          {activeReceiptTx.rememberIneligibleReason ||
                            "This recipient cannot be auto-remembered; nickname applies to this payment only."}
                        </p>
                      )}

                      <div className="space-y-1">
                        <label className="font-semibold text-[#4B5563]">Private note</label>
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="e.g. Dinner with team"
                          className="w-full rounded-xl bg-[#FAF9F2] px-3 py-2 text-xs text-[#111111] ring-1 ring-black/8 focus:ring-2 focus:ring-[#111111] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => savePrivateDetails(activeReceiptTx)}
                          className="rounded-full bg-[#111111] px-4 py-2 text-xs font-bold text-[#FFDD00] transition active:scale-95"
                        >
                          {savedFeedback || "Save"}
                        </button>
                        {(currentNote || activeNick) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditNickname("");
                              setEditNote("");
                              setEditRemember(false);
                              savePrivateDetails(activeReceiptTx, {
                                nickname: "",
                                note: "",
                                remember: false,
                                label: "Cleared",
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[#FAF9F2] px-3 py-2 text-xs font-semibold text-[#6B7280] ring-1 ring-black/8 hover:text-[#111111]"
                          >
                            <Trash2 className="h-3 w-3" />
                            Clear
                          </button>
                        )}
                        {hasRememberedRule && activeReceiptTx.matchKey && (
                          <button
                            type="button"
                            onClick={() => forgetSavedRecipient(activeReceiptTx.matchKey!)}
                            className="rounded-full bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                          >
                            Forget recipient
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2 pt-4">
              <button
                type="button"
                onClick={() => {
                  setTab(flow.returnTo === "activity" ? "activity" : "home");
                  setFlow({ name: "tabs" });
                }}
                className="w-full rounded-full bg-[#FFDD00] py-4 text-base font-extrabold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.4)] transition active:scale-[0.98]"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => {
                  // Official receipt share text NEVER includes private notes or personal nicknames
                  const text = `BahtFlow Receipt · ${activeReceiptTx.status} · ฿${activeReceiptTx.amountThb.toFixed(2)} THB ($${activeReceiptTx.amountUsd.toFixed(2)} USD) · ${activeReceiptTx.providerRecipientName} (${activeReceiptTx.identifierLabel}) · Ref ${activeReceiptTx.ref}`;
                  navigator.clipboard?.writeText(text).catch(() => {});
                  setSharedNote(true);
                }}
                className="flex w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-[#6B7280] hover:text-[#111111]"
              >
                <Share2 className="h-3.5 w-3.5" />
                {sharedNote ? "Official receipt copied (no private notes)" : "Share official receipt"}
              </button>
            </div>
          </div>
        );
      })()}

      {/* 7. ADD MONEY (Includes Receive Crypto entry) */}
      {flow.name === "add_money" && (
        <div className="bf-fade-slide flex flex-1 flex-col justify-between px-5 pt-4 pb-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Back"
                onClick={() => setFlow({ name: "tabs" })}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white ring-1 ring-black/8 active:scale-90"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-bold">Add money</span>
              <div className="w-9" />
            </div>

            <div className="rounded-3xl bg-white p-5 ring-1 ring-black/8 space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {[20, 50, 100].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAddUsd(amt)}
                    className={`rounded-full py-2.5 text-sm font-extrabold tabular-nums transition active:scale-95 ${
                      addUsd === amt
                        ? "bg-[#111111] text-[#FFDD00]"
                        : "bg-[#FAF9F2] text-[#111111]"
                    }`}
                  >
                    ${amt}
                  </button>
                ))}
              </div>

              <div className="space-y-2 text-xs">
                {(
                  [
                    ["card", "Apple Pay / Debit Card", "2.44% · Instant"],
                    ["ach", "US Bank (ACH)", "0.50% · Lowest fee"],
                  ] as const
                ).map(([id, title, sub]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAddMethod(id)}
                    className={`flex w-full items-center justify-between rounded-2xl px-4 py-3.5 text-left ring-1 transition ${
                      addMethod === id
                        ? "bg-[#FAF9F2] ring-2 ring-[#111111]"
                        : "bg-white ring-black/10"
                    }`}
                  >
                    <span className="font-bold">{title}</span>
                    <span className="text-[#6B7280]">{sub}</span>
                  </button>
                ))}
              </div>

              <p className="text-center text-xs text-[#6B7280] tabular-nums">
                You&apos;ll receive{" "}
                <strong>
                  ${(addUsd * (1 - (addMethod === "card" ? 0.0244 : 0.005))).toFixed(2)} USD
                </strong>
              </p>
            </div>

            {/* Receive Crypto Shortcut */}
            <button
              type="button"
              onClick={() => setFlow({ name: "receive_crypto", step: "asset" })}
              className="flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3.5 text-left text-xs ring-1 ring-black/8 transition active:scale-[0.99]"
            >
              <div>
                <p className="font-bold text-[#111111]">Receive crypto from another wallet</p>
                <p className="text-[11px] text-[#6B7280]">USDC on Solana Devnet · Solana Pay QR</p>
              </div>
              <span className="font-bold text-[#111111]">›</span>
            </button>
          </div>

          {paymentMode === "devnet" && (
            <p className="rounded-2xl bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950 ring-1 ring-amber-300/60">
              Card &amp; bank top-ups only credit the Demo Balance. Use{" "}
              <strong>Receive crypto from another wallet</strong> above to fund Solana Devnet USDC.
            </p>
          )}

          <button
            type="button"
            disabled={paymentMode === "devnet"}
            onClick={completeTopUp}
            className="w-full rounded-full bg-[#FFDD00] py-4 text-base font-extrabold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.4)] transition active:scale-[0.98] disabled:opacity-40"
          >
            {paymentMode === "devnet" ? "Demo Top-Up Disabled in Testnet" : `Add $${addUsd}`}
          </button>
        </div>
      )}

      {/* 8. RECEIVE CRYPTO FLOW (Asset -> Network -> Solana Pay QR + Live Devnet Deposit Detection) */}
      {flow.name === "receive_crypto" && (
        <div className="bf-fade-slide flex flex-1 flex-col justify-between overflow-y-auto px-5 pt-4 pb-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Back"
                onClick={() => {
                  if (flow.step === "asset") setFlow({ name: "manage_funds" });
                  else if (flow.step === "network") setFlow({ name: "receive_crypto", step: "asset" });
                  else setFlow({ name: "receive_crypto", step: "network" });
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white ring-1 ring-black/8 active:scale-90"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-bold">Receive Crypto</span>
              <div className="w-9" />
            </div>

            {flow.step === "asset" && (
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                  1. Select asset
                </p>
                <button
                  type="button"
                  onClick={() => setFlow({ name: "receive_crypto", step: "network" })}
                  className="flex w-full items-center justify-between rounded-2xl bg-white p-4 text-left ring-1 ring-black/8 transition active:scale-[0.99]"
                >
                  <div>
                    <p className="text-sm font-extrabold">USDC</p>
                    <p className="text-xs text-[#6B7280]">USD Coin · Spendable for PromptPay</p>
                  </div>
                  <span className="rounded-full bg-[#FFDD00] px-2.5 py-1 text-[11px] font-bold">
                    Supported
                  </span>
                </button>
                <div className="rounded-2xl bg-white/60 p-4 text-xs text-[#9CA3AF] ring-1 ring-black/5">
                  Other assets (SOL, USDT, ETH) are not enabled for direct PromptPay spending yet.
                </div>
              </div>
            )}

            {flow.step === "network" && (
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                  2. Select network
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDepositNotice(null);
                    setFlow({ name: "receive_crypto", step: "address" });
                    handleCheckDevnetDeposit();
                  }}
                  className="flex w-full items-center justify-between rounded-2xl bg-white p-4 text-left ring-1 ring-black/8 transition active:scale-[0.99]"
                >
                  <div>
                    <p className="text-sm font-extrabold">
                      {paymentMode === "production" ? "Solana Mainnet" : "Solana Devnet (Testnet)"}
                    </p>
                    <p className="text-xs text-[#6B7280]">0-SOL gasless compatible · Solana Pay QR</p>
                  </div>
                  <span className="rounded-full bg-[#10B981]/15 px-2.5 py-1 text-[11px] font-bold text-[#10B981]">
                    Verified
                  </span>
                </button>
                <div className="rounded-2xl bg-white/60 p-4 text-xs text-[#9CA3AF] ring-1 ring-black/5">
                  {paymentMode === "production"
                    ? "Send Mainnet USDC (EPjFWdd5...TDt1v) only."
                    : "Base Sepolia & mainnet deposits remain disabled in Testnet mode."}
                </div>
              </div>
            )}

            {flow.step === "address" && walletAddress && (
              <div className="space-y-3">
                <div className="rounded-3xl bg-white p-5 text-center ring-1 ring-black/8 space-y-3">
                  <div className="flex items-center justify-center gap-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                      Solana Pay · USDC ({paymentMode === "production" ? "Mainnet" : "Devnet"})
                    </p>
                    <span className="rounded-full bg-[#10B981]/15 px-2 py-0.5 text-[10px] font-bold text-[#10B981]">
                      Auto-checking
                    </span>
                  </div>
                  {solanaPayQrDataUrl && (
                    <img
                      src={solanaPayQrDataUrl}
                      alt="Solana Pay Devnet USDC QR"
                      className="mx-auto h-44 w-44 rounded-2xl ring-1 ring-black/8"
                    />
                  )}
                  <p className="font-mono text-[11px] text-[#111111] break-all">
                    {walletAddress}
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(walletAddress).catch(() => {});
                        setCopiedAddr(true);
                        setTimeout(() => setCopiedAddr(false), 1800);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#FFDD00] py-2.5 text-xs font-bold text-[#111111] active:scale-95"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedAddr ? "Copied" : "Copy address"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const mint =
                          paymentMode === "production"
                            ? DFLOW_TOKENS.USDC.mint
                            : SOLANA_DEVNET_USDC_MINT;
                        const uri = `solana:${walletAddress}?spl-token=${mint}`;
                        navigator.clipboard?.writeText(uri).catch(() => {});
                        setDepositNotice("Solana Pay QR URI copied.");
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#FAF9F2] py-2.5 text-xs font-bold text-[#111111] ring-1 ring-black/10 active:scale-95"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Share QR URI
                    </button>
                  </div>
                </div>

                {/* Clear compatibility warning */}
                <div className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-900 ring-1 ring-amber-300/60">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  {paymentMode === "production" ? (
                    <span>
                      Send <strong>only Mainnet USDC</strong> (<span className="font-mono">EPjFWd...</span>) on{" "}
                      <strong>Solana Mainnet</strong>. Other tokens or Devnet transfers are not spendable.
                    </span>
                  ) : (
                    <span>
                      Send <strong>only Devnet USDC</strong> (<span className="font-mono">4zMMC9...</span>) on{" "}
                      <strong>Solana Devnet</strong>. Other tokens or mainnet transfers are ignored.
                    </span>
                  )}
                </div>

                {/* Distinct Spendable vs Estimated Portfolio Balance */}
                <div className="rounded-2xl bg-white p-4 text-xs ring-1 ring-black/8 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">
                      {paymentMode === "production"
                        ? "Spendable Mainnet USDC"
                        : "Spendable Devnet USDC"}
                    </span>
                    <span className="font-extrabold tabular-nums text-[#111111]">
                      {(paymentMode === "production"
                        ? (mainnetBalances?.usdc ?? 0)
                        : spendableDevnetUsdc
                      ).toFixed(2)}{" "}
                      USDC
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">
                      {paymentMode === "production"
                        ? "Non-spendable Mainnet SOL"
                        : "Non-spendable Devnet SOL"}
                    </span>
                    <span className="font-medium tabular-nums text-[#6B7280]">
                      {(paymentMode === "production"
                        ? (mainnetBalances?.sol ?? 0)
                        : devnetSol
                      ).toFixed(4)}{" "}
                      SOL
                      {paymentMode !== "production" && solUsdPrice
                        ? ` (est. $${(devnetSol * solUsdPrice).toFixed(2)})`
                        : ""}
                    </span>
                  </div>
                  {depositNotice && (
                    <p className="rounded-xl bg-[#FAF9F2] px-3 py-2 text-[11px] text-[#111111]">
                      {depositNotice}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {flow.step === "address" && (
            <button
              type="button"
              disabled={checkingDeposit}
              onClick={handleCheckDevnetDeposit}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-[#111111] py-3.5 text-xs font-bold text-[#FFDD00] disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingDeposit ? "animate-spin" : ""}`} />
              {checkingDeposit ? "Checking Solana Devnet..." : "Check for deposit"}
            </button>
          )}
        </div>
      )}

      {/* MANAGE FUNDS & SAVED RECIPIENTS */}
      {flow.name === "manage_funds" && (() => {
        const eligibleAssets = (mainnetBalances?.assets ?? []).filter((a) => a.eligible);
        const ineligibleAssets = (mainnetBalances?.assets ?? []).filter((a) => !a.eligible);
        const selectableAutoAssets =
          eligibleAssets.length > 0
            ? eligibleAssets.map((a) => ({
                symbol: a.symbol,
                mint: a.mint,
                balanceUi: a.balanceUi,
              }))
            : DFLOW_CONVERTIBLE_ASSETS.map((sym) => ({
                symbol: sym,
                mint: DFLOW_TOKENS[sym as keyof typeof DFLOW_TOKENS].mint,
                balanceUi: 0,
              }));

        const activeWalletLabel =
          walletProvider === "coinbase-cdp"
            ? "Email Wallet"
            : walletProvider === "phantom"
              ? "Phantom"
              : walletProvider === "solflare"
                ? "Solflare"
                : "Built-in Test Wallet";

        return (
          <div className="bf-fade-slide flex flex-1 flex-col justify-between overflow-y-auto px-5 pt-4 pb-5">
            <div className="space-y-4">
              <div className="sticky top-0 z-10 flex items-center justify-between bg-[#FAF9F2]/95 py-1 backdrop-blur-sm">
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setFlow({ name: "tabs" })}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white ring-1 ring-black/8"
                >
                  <X className="h-4 w-4" />
                </button>
                <span className="text-sm font-bold">Manage funds</span>
                <div className="w-9" />
              </div>

              {/* Primary Balance & Funding Actions */}
              <div className="rounded-3xl bg-white p-5 ring-1 ring-black/8 space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] text-[#6B7280]">
                      {paymentMode === "production"
                        ? "Spendable Mainnet USDC"
                        : paymentMode === "devnet"
                          ? "Spendable Devnet USDC"
                          : "Spendable balance"}
                    </p>
                    <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-[#111111]">
                      {paymentMode === "production"
                        ? `${(mainnetBalances?.usdc ?? 0).toFixed(2)} USDC`
                        : paymentMode === "devnet"
                          ? `${spendableDevnetUsdc.toFixed(2)} USDC`
                          : `$${balanceUsd.toFixed(2)} USD`}
                    </p>
                  </div>
                  <span className="rounded-full bg-[#FAF9F2] px-2.5 py-1 text-[10px] font-bold text-[#6B7280] ring-1 ring-black/6">
                    {paymentMode === "production"
                      ? "Mainnet"
                      : paymentMode === "devnet"
                        ? "Testnet"
                        : "Demo"}
                  </span>
                </div>

                {paymentMode === "demo" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFlow({ name: "add_money" })}
                      className="min-h-[42px] rounded-full bg-[#FFDD00] py-3 text-xs font-extrabold text-[#111111] transition active:scale-95"
                    >
                      + Add money
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlow({ name: "receive_crypto", step: "asset" })}
                      className="min-h-[42px] rounded-full bg-[#111111] py-3 text-xs font-extrabold text-white transition active:scale-95"
                    >
                      Receive USDC
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFlow({ name: "receive_crypto", step: "asset" })}
                    className="min-h-[42px] w-full rounded-full bg-[#111111] py-3 text-xs font-extrabold text-white transition active:scale-95"
                  >
                    Receive {paymentMode === "production" ? "Mainnet" : "Devnet"} USDC
                  </button>
                )}
              </div>

              {pendingRecoveryOrder && (
                <div className="rounded-3xl bg-amber-50 p-4 ring-1 ring-amber-300/60 space-y-2 text-xs text-amber-950">
                  <p className="font-bold">Pending payment: {pendingRecoveryOrder.orderId}</p>
                  <p className="text-[11px]">
                    ฿{pendingRecoveryOrder.amountThb.toFixed(2)} to{" "}
                    {pendingRecoveryOrder.recipientName}
                  </p>
                  {recoveryNotice && (
                    <p className="rounded-xl bg-white/80 px-2.5 py-1.5 text-[11px]">
                      {recoveryNotice}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={resumePendingOrder}
                    className="rounded-full bg-[#111111] px-3.5 py-1.5 text-[11px] font-bold text-[#FFDD00]"
                  >
                    Check status
                  </button>
                </div>
              )}

              {/* Payment Account (Progressive disclosure for switching wallets) */}
              <div className="rounded-3xl bg-white p-4 ring-1 ring-black/8 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2]">
                      <Wallet className="h-4 w-4 text-[#111111]" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-[#111111]">{activeWalletLabel}</p>
                      <p className="truncate font-mono text-[10px] text-[#6B7280]">
                        {walletAddress
                          ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`
                          : "Not connected"}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWalletOptions((v) => !v)}
                    className="rounded-full bg-[#FAF9F2] px-3 py-1.5 text-[11px] font-bold text-[#111111] ring-1 ring-black/8"
                  >
                    {showWalletOptions ? "Done" : "Switch"}
                  </button>
                </div>

                {showWalletOptions && (
                  <div className="space-y-2.5 border-t border-black/6 pt-3">
                    <div className="grid grid-cols-2 gap-1.5">
                      {(["coinbase-cdp", "phantom", "solflare", "devnet-local"] as const).map(
                        (pid) => (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => connectWalletProvider(pid)}
                            className={`rounded-2xl py-2 text-[11px] font-bold ring-1 transition ${
                              walletProvider === pid
                                ? "bg-[#111111] text-[#FFDD00] ring-[#111111]"
                                : "bg-[#FAF9F2] text-[#111111] ring-black/8"
                            }`}
                          >
                            {pid === "coinbase-cdp"
                              ? "Email Wallet"
                              : pid === "phantom"
                                ? "Phantom"
                                : pid === "solflare"
                                  ? "Solflare"
                                  : "Built-in Test"}
                          </button>
                        )
                      )}
                    </div>

                    {walletError && (
                      <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                        {walletError}
                      </p>
                    )}

                    {walletProvider === "coinbase-cdp" && cdp.cdpConfigured && (
                      <div className="flex items-center justify-between rounded-2xl bg-[#FAF9F2] p-3">
                        <span className="font-semibold text-[#111111]">
                          {cdp.isSignedIn ? "Signed in" : "Sign in with email"}
                        </span>
                        <CdpEmbeddedAuthButton />
                      </div>
                    )}
                  </div>
                )}

                {kycState.prodKeysConfigured && (() => {
                  const isVerifiedFounderWallet =
                    walletProvider === "coinbase-cdp" ||
                    ((walletProvider === "phantom" || walletProvider === "solflare") &&
                      verifiedExternalAddress === walletAddress);
                  const isExternalUnverified =
                    (walletProvider === "phantom" || walletProvider === "solflare") &&
                    verifiedExternalAddress !== walletAddress;
                  return (
                    <div className="flex items-center justify-between border-t border-black/6 pt-2.5">
                      <div className="min-w-0 pr-2">
                        <p className="font-semibold text-[#111111]">
                          {isVerifiedFounderWallet && kycState.thMarketStatus === "APPROVED"
                            ? "Identity verified"
                            : isExternalUnverified
                              ? "Verify wallet ownership"
                              : "Identity verification"}
                        </p>
                        <p className="text-[10px] text-[#6B7280]">
                          {walletProvider === "devnet-local"
                            ? "Switch to Email Wallet or Phantom/Solflare for Production"
                            : isExternalUnverified
                              ? "Sign a free message to link this wallet to your approved KYC"
                              : kycState.thMarketStatus === "APPROVED"
                                ? "Ready for real PromptPay payments"
                                : kycState.rejectReason
                                  ? kycState.rejectReason
                                  : "Required once before real payments"}
                        </p>
                      </div>
                      {walletProvider === "devnet-local" ? (
                        <span className="shrink-0 rounded-full bg-black/6 px-2.5 py-1 text-[10px] font-bold text-[#6B7280]">
                          Test wallet
                        </span>
                      ) : isExternalUnverified ? (
                        <button
                          type="button"
                          disabled={verifyWalletBusy || !walletAddress}
                          onClick={verifyExternalWalletOwnership}
                          className="min-h-[38px] shrink-0 rounded-full bg-[#FFDD00] px-3.5 py-1.5 text-[11px] font-extrabold text-[#111111] disabled:opacity-40"
                        >
                          {verifyWalletBusy ? "Signing..." : "Verify wallet"}
                        </button>
                      ) : kycState.thMarketStatus === "APPROVED" ? (
                        <span className="shrink-0 rounded-full bg-[#10B981]/15 px-2.5 py-1 text-[10px] font-bold text-[#10B981]">
                          Approved
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={kycState.loading}
                          onClick={startIdentityVerification}
                          className="min-h-[38px] shrink-0 rounded-full bg-[#FFDD00] px-3.5 py-1.5 text-[11px] font-extrabold text-[#111111] disabled:opacity-40"
                        >
                          {kycState.loading ? "Opening..." : "Verify identity"}
                        </button>
                      )}
                    </div>
                  );
                })()}
                {kycState.error && (
                  <p className="rounded-xl bg-rose-50 px-3 py-2 text-[10px] text-rose-700">
                    {kycState.error}
                  </p>
                )}
              </div>

              {/* Auto Convert (Off by default; dynamic eligible wallet assets) */}
              <div className="rounded-3xl bg-white p-4 ring-1 ring-black/8 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-bold text-[#111111]">Auto Convert</p>
                    <p className="text-[10px] text-[#6B7280]">
                      Use USDC first; convert shortfall only when needed
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateAutoConvert({ enabled: !autoConvert.enabled })}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                      autoConvert.enabled
                        ? "bg-[#10B981] text-white"
                        : "bg-black/8 text-[#6B7280]"
                    }`}
                  >
                    {autoConvert.enabled ? "On" : "Off"}
                  </button>
                </div>

                {autoConvert.enabled && (
                  <div className="space-y-2.5 border-t border-black/6 pt-2.5">
                    <div>
                      <p className="mb-1 text-[10px] font-semibold text-[#6B7280]">
                        Allowed eligible asset
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectableAutoAssets.map((item) => (
                          <button
                            key={item.mint}
                            type="button"
                            onClick={() =>
                              updateAutoConvert({ asset: item.symbol, assetMint: item.mint })
                            }
                            className={`rounded-xl px-3 py-1.5 text-[11px] font-bold ring-1 ${
                              autoConvert.asset === item.symbol
                                ? "bg-[#111111] text-[#FFDD00] ring-[#111111]"
                                : "bg-[#FAF9F2] text-[#111111] ring-black/8"
                            }`}
                          >
                            {item.symbol}
                            {item.balanceUi > 0 ? ` (${item.balanceUi.toFixed(2)})` : ""}
                          </button>
                        ))}
                      </div>
                      {ineligibleAssets.length > 0 && (
                        <p className="mt-1.5 text-[10px] text-[#9CA3AF]">
                          Excluded (frozen/illiquid/no route):{" "}
                          {ineligibleAssets.map((a) => a.symbol).join(", ")}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="mb-1 text-[10px] font-semibold text-[#6B7280]">
                        Max conversion per payment
                      </p>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[10, 25, 50, 100].map((cap) => (
                          <button
                            key={cap}
                            type="button"
                            onClick={() => updateAutoConvert({ maxPerPaymentUsd: cap })}
                            className={`rounded-xl py-1.5 text-[11px] font-bold ring-1 ${
                              autoConvert.maxPerPaymentUsd === cap
                                ? "bg-[#FFDD00] text-[#111111] ring-[#FFDD00]"
                                : "bg-[#FAF9F2] text-[#111111] ring-black/8"
                            }`}
                          >
                            ${cap}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Secondary Manual Convert link */}
              <button
                type="button"
                onClick={() => setFlow({ name: "convert" })}
                className="flex w-full items-center justify-between rounded-3xl bg-white px-4 py-3.5 text-left text-xs ring-1 ring-black/8 transition active:scale-[0.99]"
              >
                <div className="flex items-center gap-2.5">
                  <ArrowLeftRight className="h-4 w-4 text-[#111111]" />
                  <div>
                    <p className="font-bold text-[#111111]">Convert tokens to USDC</p>
                    <p className="text-[10px] text-[#6B7280]">
                      Manual conversion for any supported Solana token
                    </p>
                  </div>
                </div>
                <span className="font-bold text-[#6B7280]">›</span>
              </button>

              {/* Saved Remembered Recipients */}
              <div className="rounded-3xl bg-white p-4 ring-1 ring-black/8 space-y-2.5">
                <p className="text-xs font-bold text-[#111111]">
                  Remembered Recipients ({savedRulesList.length})
                </p>
                {savedRulesList.length === 0 ? (
                  <p className="text-[11px] text-[#6B7280]">No saved recipient nicknames.</p>
                ) : (
                  <div className="divide-y divide-black/6 text-xs">
                    {savedRulesList.map(([key, rule]) => (
                      <div key={key} className="flex items-center justify-between py-2">
                        <div className="min-w-0 pr-2">
                          <p className="truncate font-bold">{rule.nickname}</p>
                          <p className="truncate text-[10px] text-[#6B7280]">
                            {rule.expectedOfficialName} · {rule.maskedIdentifier}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => forgetSavedRecipient(key)}
                          className="shrink-0 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700"
                        >
                          Forget
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Developer & Testnet Tools (Collapsed by default) */}
              <div className="rounded-3xl bg-white/70 p-4 ring-1 ring-black/6 text-xs">
                <button
                  type="button"
                  onClick={() => setShowDevTools((v) => !v)}
                  className="flex w-full items-center justify-between font-semibold text-[#6B7280]"
                >
                  <span>Developer &amp; Testnet Tools</span>
                  <span>{showDevTools ? "Hide" : "Show"}</span>
                </button>

                {showDevTools && (
                  <div className="mt-3 space-y-3 border-t border-black/6 pt-3">
                    <div>
                      <p className="mb-1.5 text-[11px] font-semibold text-[#6B7280]">
                        Payment rail
                      </p>
                      <div className="grid grid-cols-3 gap-1 rounded-full bg-[#FAF9F2] p-1">
                        <button
                          type="button"
                          onClick={() => switchPaymentMode("demo")}
                          className={`min-h-[36px] rounded-full py-1.5 text-[11px] font-bold transition ${
                            paymentMode === "demo" ? "bg-[#111111] text-white" : "text-[#6B7280]"
                          }`}
                        >
                          Demo
                        </button>
                        <button
                          type="button"
                          onClick={() => switchPaymentMode("devnet")}
                          className={`min-h-[36px] rounded-full py-1.5 text-[11px] font-bold transition ${
                            paymentMode === "devnet"
                              ? "bg-[#FFDD00] text-[#111111]"
                              : "text-[#6B7280]"
                          }`}
                        >
                          Devnet
                        </button>
                        <button
                          type="button"
                          onClick={() => switchPaymentMode("production")}
                          className={`min-h-[36px] rounded-full py-1.5 text-[11px] font-bold transition ${
                            paymentMode === "production"
                              ? "bg-[#10B981] text-white"
                              : "text-[#6B7280]"
                          }`}
                        >
                          Production
                        </button>
                      </div>
                      {paymentMode === "production" && (
                        <p className="mt-1.5 text-[10px] text-[#6B7280]">
                          {productionReadiness.productionEnabled
                            ? `Founder pilot active (max ฿${productionReadiness.maxPilotThb})`
                            : "Kill-switch active (PRODUCTION_PAYMENTS_ENABLED=false)"}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5 rounded-2xl bg-[#FAF9F2] p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#111111]">
                          Signing Test (0-SOL Dry-Run)
                        </span>
                        <button
                          type="button"
                          disabled={walletSignTestBusy || !walletAddress}
                          onClick={runWalletDryRunSignTest}
                          className="rounded-full bg-[#FFDD00] px-3 py-1 text-[10px] font-extrabold text-[#111111] disabled:opacity-40"
                        >
                          {walletSignTestBusy ? "Signing..." : "Test Sign"}
                        </button>
                      </div>
                      {walletSignTestStatus && (
                        <p className="rounded-xl bg-white px-2.5 py-1.5 text-[10px] font-medium text-[#111111]">
                          {walletSignTestStatus}
                        </p>
                      )}
                    </div>

                    {walletProvider === "devnet-local" && (
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            if (revealedSecret) {
                              setRevealedSecret(null);
                            } else {
                              setRevealedSecret(localAdapterRef.current?.exportSecret() ?? null);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111111] underline"
                        >
                          <KeyRound className="h-3 w-3" />
                          {revealedSecret ? "Hide recovery key" : "Export recovery key"}
                        </button>
                        {revealedSecret && (
                          <p className="mt-1.5 rounded-xl bg-[#FAF9F2] p-2 font-mono text-[10px] break-all text-[#111111]">
                            {revealedSecret}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div />
          </div>
        );
      })()}

      {/* MANUAL CONVERT (SHARED DFLOW SWAP ENGINE · MAINNET READ-ONLY / SAFE SIMULATION) */}
      {flow.name === "convert" && (() => {
        const discoveredEligible = (mainnetBalances?.assets ?? []).filter((a) => a.eligible);
        const convertOptions =
          discoveredEligible.length > 0
            ? discoveredEligible.map((a) => ({
                symbol: a.symbol,
                mint: a.mint,
                decimals: a.decimals,
                balanceUi: a.balanceUi,
              }))
            : DFLOW_CONVERTIBLE_ASSETS.map((sym) => {
                const tok = DFLOW_TOKENS[sym as keyof typeof DFLOW_TOKENS];
                return {
                  symbol: tok.symbol,
                  mint: tok.mint,
                  decimals: tok.decimals,
                  balanceUi: 0,
                };
              });

        const selectedOption =
          convertOptions.find((o) => o.mint === convertMint) ?? convertOptions[0];
        const parsedConvertAmt = Number.parseFloat(convertAmountStr);
        const convertInsufficient =
          Number.isFinite(parsedConvertAmt) && parsedConvertAmt > selectedOption.balanceUi;

        return (
          <div className="bf-fade-slide flex flex-1 flex-col justify-between overflow-y-auto px-5 pt-4 pb-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  aria-label="Back"
                  onClick={() => setFlow({ name: "manage_funds" })}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white ring-1 ring-black/8"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-bold">Convert to USDC</span>
                <div className="w-9" />
              </div>

              {/* Balances Summary */}
              <div className="rounded-3xl bg-white p-4 ring-1 ring-black/8 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#111111]">Wallet Balances</span>
                  <span className="rounded-full bg-[#FAF9F2] px-2 py-0.5 text-[10px] font-bold text-[#6B7280] ring-1 ring-black/6">
                    Dry-run preview
                  </span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#6B7280]">Available {selectedOption.symbol} (Mainnet)</span>
                  <span className="font-bold tabular-nums">
                    {selectedOption.balanceUi.toFixed(4)} {selectedOption.symbol}
                  </span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#6B7280]">
                    {paymentMode === "devnet" ? "Spendable Devnet USDC" : "Mainnet USDC"}
                  </span>
                  <span className="font-bold tabular-nums">
                    {paymentMode === "devnet"
                      ? spendableDevnetUsdc.toFixed(2)
                      : (mainnetBalances ? mainnetBalances.usdc.toFixed(2) : "0.00")}{" "}
                    USDC
                  </span>
                </div>
              </div>

              {/* Asset & Amount Input */}
              <div className="rounded-3xl bg-white p-4 ring-1 ring-black/8 space-y-3 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  {convertOptions.map((opt) => (
                    <button
                      key={opt.mint}
                      type="button"
                      onClick={() => {
                        setConvertAsset(opt.symbol);
                        setConvertMint(opt.mint);
                        setConvertDecimals(opt.decimals);
                        setConvertAmountStr(opt.symbol === "SOL" ? "0.1" : "10");
                      }}
                      className={`rounded-2xl px-3.5 py-2 text-xs font-bold ring-1 ${
                        convertMint === opt.mint
                          ? "bg-[#111111] text-[#FFDD00] ring-[#111111]"
                          : "bg-[#FAF9F2] text-[#111111] ring-black/8"
                      }`}
                    >
                      {opt.symbol} → USDC
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    value={convertAmountStr}
                    onChange={(e) => setConvertAmountStr(e.target.value)}
                    className="w-full rounded-2xl bg-[#FAF9F2] px-3.5 py-2.5 text-base font-extrabold tabular-nums text-[#111111] ring-1 ring-black/10 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      fetchManualConvertQuote(
                        selectedOption.symbol,
                        convertAmountStr,
                        selectedOption.mint,
                        selectedOption.decimals
                      )
                    }
                    className="shrink-0 rounded-2xl bg-[#FFDD00] px-3.5 py-2.5 text-xs font-extrabold text-[#111111]"
                  >
                    Quote
                  </button>
                </div>

                {selectedOption.symbol === "SOL" && (
                  <div className="flex gap-1.5">
                    {["0.05", "0.1", "0.25"].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setConvertAmountStr(p)}
                        className="rounded-full bg-[#FAF9F2] px-3 py-1 text-[11px] font-bold text-[#111111] ring-1 ring-black/8"
                      >
                        {p} SOL
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Live Quote Details (Progressive Disclosure) */}
              {convertLoading && (
                <div className="rounded-3xl bg-white p-4 text-center text-xs text-[#6B7280] ring-1 ring-black/8">
                  Fetching live conversion quote...
                </div>
              )}

              {convertQuote && !convertLoading && (
                <div className="divide-y divide-black/6 rounded-3xl bg-white px-4 py-1 text-xs ring-1 ring-black/8">
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Estimated USDC received</span>
                    <span className="font-extrabold tabular-nums text-[#111111]">
                      {convertQuote.estimatedUsdc.toFixed(4)} USDC
                    </span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Minimum guaranteed</span>
                    <span className="font-bold tabular-nums">
                      {convertQuote.minExpectedUsdc.toFixed(4)} USDC
                    </span>
                  </div>
                  <div className="py-2.5">
                    <button
                      type="button"
                      onClick={() => setShowConvertAdvanced((v) => !v)}
                      className="flex w-full items-center justify-between text-[11px] font-semibold text-[#6B7280]"
                    >
                      <span>Advanced quote details</span>
                      <span>{showConvertAdvanced ? "Hide" : "Show"}</span>
                    </button>
                    {showConvertAdvanced && (
                      <div className="mt-2 space-y-1 rounded-2xl bg-[#FAF9F2] p-2.5 text-[10px] text-[#4B5563]">
                        <div className="flex justify-between">
                          <span>Max slippage / impact</span>
                          <span className="font-semibold">
                            {(convertQuote.slippageBps / 100).toFixed(2)}% ·{" "}
                            {convertQuote.priceImpactPct.toFixed(3)}%
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Est. network fee</span>
                          <span className="font-semibold">
                            ~{convertQuote.estimatedNetworkFeeSol} SOL
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Route &amp; format</span>
                          <span className="font-semibold">
                            {convertQuote.routeSummary} · {convertQuote.transactionVersion}
                          </span>
                        </div>
                        {dflowTier && (
                          <div className="flex justify-between">
                            <span>Liquidity tier</span>
                            <span className="font-semibold">
                              {dflowTier === "production-key" ? "DFlow Key Active" : "DFlow Dev Tier"}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {convertInsufficient && (
                <p className="rounded-2xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
                  Insufficient {selectedOption.symbol} balance ({selectedOption.balanceUi.toFixed(4)} available).
                </p>
              )}
              {convertError && (
                <p className="rounded-2xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
                  {convertError}
                </p>
              )}
              {convertNotice && (
                <p className="rounded-2xl bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
                  {convertNotice}
                </p>
              )}
            </div>

            <div className="space-y-2 pt-3">
              <button
                type="button"
                disabled={!convertQuote || convertLoading || convertSimulating || convertInsufficient}
                onClick={() => runManualConvert(selectedOption.balanceUi)}
                className="w-full rounded-full bg-[#111111] py-3.5 text-sm font-extrabold text-[#FFDD00] disabled:opacity-40"
              >
                {convertSimulating
                  ? "Simulating Conversion..."
                  : convertQuote
                    ? `Preview ${convertQuote.inputAmountUi} ${convertQuote.inputSymbol} → USDC`
                    : "Get Quote"}
              </button>
              <p className="text-center text-[10px] text-[#6B7280]">
                Simulated preview only · Does not execute swaps or add spendable USDC
              </p>
            </div>
          </div>
        );
      })()}
    </MobileAppShell>
  );
}
