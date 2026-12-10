"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Droplets,
  FlaskConical,
  History,
  KeyRound,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react";
import {
  getThaiQrFixtures,
  parseThaiPromptPayQr,
  type ParsedPromptPayQr,
} from "@/lib/promptpay";
import type {
  AuthorizationProof,
  NormalizedQuote,
  PaymentRecord,
} from "@/lib/providers/types";
import { QrCameraScanner } from "@/components/QrCameraScanner";
import {
  createFreshDevnetWallet,
  fetchDevnetBalances,
  loadOrCreateDevnetWallet,
  partialSignSponsoredDevnetTx,
  signAndBroadcastDevnetTx,
  type LocalDevnetWallet,
} from "@/lib/devnet-wallet";

type DemoTab = "pay" | "history";
type ActiveProviderMode = "SIMULATED" | "GAIAN_SANDBOX_TESTNET";

interface ProviderRouteInfo {
  chainId: number;
  chainKey: string;
  label: string;
  testnetNetwork: string;
  tokens: Array<"USDC" | "USDT">;
  sandboxVerified: boolean;
  notes: string;
}

interface GaianOrderState {
  orderId: string;
  orderToken: string;
  status: number;
  statusLabel: string;
  depositAddress: string;
  tokenAddress?: string;
  settlementAmount: string;
  settlementAmountBaseUnits?: string;
  settlementCurrency: string;
  encodedTransaction?: string;
  expiresAt?: string;
  txHash?: string;
  restored?: boolean;
}

const SANDBOX_ORDER_STORAGE_KEY = "bahtflow_sandbox_order_v1";

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
    solana?: {
      isPhantom?: boolean;
      connect: () => Promise<{ publicKey: { toString: () => string } }>;
      signAndSendTransaction?: (tx: unknown) => Promise<{ signature: string }>;
    };
  }
}

function randomBytes32Hex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return (
    "0x" +
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  );
}

const TERMINAL_GAIAN_STATUSES = new Set([10, 20, 21, 22]);

export function DemoPayWidget() {
  const fixtures = useMemo(() => getThaiQrFixtures(), []);
  const [activeTab, setActiveTab] = useState<DemoTab>("pay");

  // Provider-agnostic rail selection (Simulated default; Gaian Sandbox when configured server-side)
  const [providerMode, setProviderMode] = useState<ActiveProviderMode>("SIMULATED");
  const [gaianAvailable, setGaianAvailable] = useState(false);
  const [gaianUnavailableReason, setGaianUnavailableReason] = useState<string | null>(null);
  const [gaianRoutes, setGaianRoutes] = useState<ProviderRouteInfo[]>([]);
  const [requiresAccessCode, setRequiresAccessCode] = useState(false);
  const [sandboxAccessCode, setSandboxAccessCode] = useState("");
  const [faucetAvailable, setFaucetAvailable] = useState(false);
  const [selectedChainId, setSelectedChainId] = useState<number>(101); // Solana Devnet default

  // Built-in browser-local Solana Devnet test wallet (Testnet Only)
  const [devnetWallet, setDevnetWallet] = useState<LocalDevnetWallet | null>(null);
  const [devnetBalances, setDevnetBalances] = useState<{ sol: number; usdc: number } | null>(null);
  const [useBuiltInDevnetWallet, setUseBuiltInDevnetWallet] = useState(true);
  const [gasMode, setGasMode] = useState<"KORA_GASLESS" | "NATIVE_SOL">("KORA_GASLESS");
  const [lastGasFeeUsdc, setLastGasFeeUsdc] = useState<string | null>(null);
  const [fundingWallet, setFundingWallet] = useState(false);
  const [signingAndPaying, setSigningAndPaying] = useState(false);
  const [quoteToken, setQuoteToken] = useState<string | null>(null);

  // Step 1: QR input & parsing
  const [rawQr, setRawQr] = useState(fixtures[0].qr);
  const [allowTag29Preview, setAllowTag29Preview] = useState(true);
  const parsed: ParsedPromptPayQr = useMemo(() => parseThaiPromptPayQr(rawQr), [rawQr]);
  const [gaianParsed, setGaianParsed] = useState<{
    qrProvider?: string;
    beneficiaryName?: string;
    currency?: string;
    amount?: number | null;
    isValid?: boolean;
  } | null>(null);

  // Step 2: THB amount & stablecoin selection
  const [manualAmountThb, setManualAmountThb] = useState("50");
  const [tokenSymbol, setTokenSymbol] = useState<"USDC" | "USDT">("USDC");
  const effectiveAmountThb = parsed.amountThb ?? (Number.parseFloat(manualAmountThb) || 0);

  // Step 3: Quote
  const [quote, setQuote] = useState<NormalizedQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Step 4A: Simulated Authorization & Settlement
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [solanaAddress, setSolanaAddress] = useState<string | null>(null);
  const [simulateOutcome, setSimulateOutcome] = useState<
    "SETTLED" | "AMBIGUOUS" | "FAILED_AFTER_ONCHAIN"
  >("SETTLED");
  const [submitting, setSubmitting] = useState(false);
  const [paymentResult, setPaymentResult] = useState<PaymentRecord | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Step 4B: Gaian Sandbox Order, Verification & Status Polling
  const [gaianOrder, setGaianOrder] = useState<GaianOrderState | null>(null);
  const [txHashInput, setTxHashInput] = useState("");
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [pollingOrder, setPollingOrder] = useState(false);

  // Session history
  const [history, setHistory] = useState<PaymentRecord[]>([]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Discover available providers from server (never exposes secrets)
  useEffect(() => {
    fetch("/api/providers")
      .then((r) => r.json())
      .then((data) => {
        const gaian = data?.providers?.find(
          (p: { mode: string }) => p.mode === "GAIAN_SANDBOX_TESTNET"
        );
        if (gaian) {
          setGaianAvailable(Boolean(gaian.available));
          setGaianUnavailableReason(gaian.unavailableReason ?? null);
          setRequiresAccessCode(Boolean(gaian.requiresAccessCode));
          setFaucetAvailable(Boolean(gaian.faucetAvailable));
          if (Array.isArray(gaian.routes)) setGaianRoutes(gaian.routes);
        }
      })
      .catch(() => {});
  }, []);

  // Initialize browser-local Devnet wallet & restore any interrupted sandbox order
  useEffect(() => {
    const w = loadOrCreateDevnetWallet();
    setDevnetWallet(w);
    fetchDevnetBalances(w.address)
      .then(setDevnetBalances)
      .catch(() => {});

    try {
      const savedOrder = window.localStorage.getItem(SANDBOX_ORDER_STORAGE_KEY);
      if (savedOrder) {
        const parsedOrder = JSON.parse(savedOrder) as GaianOrderState;
        if (parsedOrder?.orderId && parsedOrder?.orderToken) {
          setGaianOrder({ ...parsedOrder, restored: true });
          if (parsedOrder.txHash) setTxHashInput(parsedOrder.txHash);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Persist active Gaian sandbox order for interrupted-session recovery
  useEffect(() => {
    try {
      if (gaianOrder) {
        window.localStorage.setItem(
          SANDBOX_ORDER_STORAGE_KEY,
          JSON.stringify({ ...gaianOrder, restored: false })
        );
      } else {
        window.localStorage.removeItem(SANDBOX_ORDER_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, [gaianOrder]);

  const sandboxHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (sandboxAccessCode.trim()) {
      headers["x-sandbox-access"] = sandboxAccessCode.trim();
    }
    return headers;
  }, [sandboxAccessCode]);

  const activeSolanaAddress =
    useBuiltInDevnetWallet && devnetWallet ? devnetWallet.address : solanaAddress;

  const refreshDevnetBalances = useCallback(async (addr?: string | null) => {
    const target = addr ?? activeSolanaAddress;
    if (!target) return;
    try {
      const bal = await fetchDevnetBalances(target);
      setDevnetBalances(bal);
    } catch {
      // ignore transient RPC errors
    }
  }, [activeSolanaAddress]);

  const refreshHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/payments");
      const data = (await res.json()) as { payments?: PaymentRecord[] };
      if (Array.isArray(data.payments) && data.payments.length > 0) {
        setHistory((prev) => {
          const seen = new Set(data.payments!.map((p) => p.paymentId));
          const merged = [...data.payments!, ...prev.filter((p) => !seen.has(p.paymentId))];
          return merged.sort((a, b) => b.createdAt - a.createdAt);
        });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  // Automatic status polling fallback for active Gaian sandbox orders
  useEffect(() => {
    if (!gaianOrder || !pollingOrder) return;
    if (TERMINAL_GAIAN_STATUSES.has(gaianOrder.status)) {
      setPollingOrder(false);
      return;
    }
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "getOrderStatus",
            orderId: gaianOrder.orderId,
            orderToken: gaianOrder.orderToken,
          }),
        });
        const data = await res.json();
        if (res.ok && data.status) {
          setGaianOrder((prev) =>
            prev
              ? {
                  ...prev,
                  status: data.status.status,
                  statusLabel: data.status.statusLabel,
                }
              : prev
          );
          if (TERMINAL_GAIAN_STATUSES.has(data.status.status)) {
            setPollingOrder(false);
            refreshDevnetBalances();
          }
        }
      } catch {
        // keep polling
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [gaianOrder, pollingOrder, sandboxHeaders, refreshDevnetBalances]);

  const quoteRemainingSec = quote ? Math.max(0, Math.ceil((quote.expiresAt - nowMs) / 1000)) : 0;
  const quoteExpired = quote !== null && quoteRemainingSec === 0;

  function resetFlowState() {
    setQuote(null);
    setQuoteToken(null);
    setQuoteError(null);
    setPaymentResult(null);
    setPaymentError(null);
    setGaianOrder(null);
    setGaianParsed(null);
    setVerifyMessage(null);
    setTxHashInput("");
    setPollingOrder(false);
  }

  async function handleGetQuote() {
    setLoadingQuote(true);
    setQuoteError(null);
    setPaymentResult(null);
    setPaymentError(null);
    setGaianOrder(null);
    setQuoteToken(null);
    setVerifyMessage(null);

    try {
      if (providerMode === "GAIAN_SANDBOX_TESTNET") {
        // 1. Live Gaian sandbox parseQr preview
        const parseRes = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({ action: "parseQr", qrCode: rawQr }),
        });
        const parseData = await parseRes.json();
        if (!parseRes.ok && parseRes.status === 401) {
          setQuoteError(parseData.error || "Enter the sandbox access code first.");
          return;
        }
        if (parseRes.ok && parseData.parsed) {
          setGaianParsed(parseData.parsed);
        }

        // 2. Live Gaian sandbox quote
        const qRes = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "quote",
            qrCode: rawQr,
            amountThb: effectiveAmountThb,
            chainId: selectedChainId,
            tokenSymbol,
            fromAddress:
              selectedChainId === 101
                ? activeSolanaAddress ?? undefined
                : walletAddress ?? undefined,
          }),
        });
        const qData = await qRes.json();
        if (!qRes.ok) {
          setQuote(null);
          setQuoteError(qData.error || "Gaian sandbox quote failed");
        } else {
          setQuote(qData.quote);
          setQuoteToken(qData.quoteToken ?? null);
        }
      } else {
        const res = await fetch("/api/quotes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            qrCode: rawQr,
            amountThb: effectiveAmountThb,
            allowTag29Preview,
            tokenSymbol,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setQuote(null);
          setQuoteError(data.error || "Quote failed");
        } else {
          setQuote(data.quote);
        }
      }
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoadingQuote(false);
    }
  }

  async function handleGaianPlaceOrder() {
    if (!quote || !quoteToken) return;
    setSubmitting(true);
    setPaymentError(null);
    setVerifyMessage(null);
    try {
      const res = await fetch("/api/gaian/sandbox", {
        method: "POST",
        headers: sandboxHeaders(),
        body: JSON.stringify({
          action: "placeOrder",
          quoteId: quote.quoteId,
          quoteToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPaymentError(data.error || "Failed to place Gaian sandbox order");
      } else {
        setGaianOrder({
          ...data.order,
          orderToken: data.orderToken,
          restored: false,
        });
      }
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Order placement error");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitGaianVerification(order: GaianOrderState, signature: string) {
    const res = await fetch("/api/gaian/sandbox", {
      method: "POST",
      headers: sandboxHeaders(),
      body: JSON.stringify({
        action: "verifyOrder",
        orderId: order.orderId,
        orderToken: order.orderToken,
        transactionHash: signature.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPaymentError(data.error || "Verification request failed");
      return;
    }
    const v = data.verification;
    setVerifyMessage(
      `Verify status: ${v?.statusLabel ?? v?.status} — ${v?.message ?? "Checked"}`
    );
    setGaianOrder((prev) => (prev ? { ...prev, txHash: signature.trim() } : prev));
    if (v?.status === 1) {
      setPollingOrder(true);
    } else if (v?.status === 2) {
      setGaianOrder((prev) =>
        prev ? { ...prev, status: 20, statusLabel: "failed" } : prev
      );
    }
  }

  async function handleGaianVerifyOrder() {
    if (!gaianOrder || !txHashInput.trim()) return;
    setSubmitting(true);
    setPaymentError(null);
    setVerifyMessage(null);
    try {
      await submitGaianVerification(gaianOrder, txHashInput.trim());
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Verification error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFundDevnetWallet() {
    if (!activeSolanaAddress) return;
    setFundingWallet(true);
    setPaymentError(null);
    const faucetMode = gasMode === "KORA_GASLESS" ? "usdc_only" : "sol_and_usdc";
    try {
      const res = await fetch("/api/gaian/sandbox", {
        method: "POST",
        headers: sandboxHeaders(),
        body: JSON.stringify({
          action: "faucet",
          walletAddress: activeSolanaAddress,
          faucetMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPaymentError(data.error || "Devnet faucet failed");
      } else {
        setVerifyMessage(
          faucetMode === "usdc_only"
            ? "Dripped 2 Devnet USDC (0 SOL kept for gasless test). Confirming balance..."
            : "Dripped Devnet SOL + 2 USDC. Confirming balance..."
        );
        await new Promise((r) => setTimeout(r, 4000));
        await refreshDevnetBalances(activeSolanaAddress);
        setVerifyMessage("Devnet test wallet funded (free testnet tokens only).");
      }
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Devnet faucet error");
    } finally {
      setFundingWallet(false);
    }
  }

  async function handleSignAndPayDevnet() {
    if (!gaianOrder) return;
    if (!devnetWallet || !useBuiltInDevnetWallet) {
      setPaymentError("Switch to Built-in Devnet Wallet or paste your external wallet tx signature.");
      return;
    }
    const neededUsdc = Number.parseFloat(gaianOrder.settlementAmount) + (gasMode === "KORA_GASLESS" ? 0.005 : 0);
    if (devnetBalances && devnetBalances.usdc < neededUsdc) {
      setPaymentError(
        `Insufficient Devnet USDC (have ${devnetBalances.usdc.toFixed(2)}, need ~${neededUsdc.toFixed(3)} USDC). Click "Fund USDC Only (0 SOL)" above or drip free Solana Devnet USDC to ${devnetWallet.address} via faucet.circle.com.`
      );
      return;
    }
    setSigningAndPaying(true);
    setPaymentError(null);
    setLastGasFeeUsdc(null);
    try {
      let signature: string;

      if (gasMode === "KORA_GASLESS") {
        setVerifyMessage("Preparing 0-SOL sponsored tx via Candide Hosted Kora...");
        const prepRes = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "prepareGasless",
            orderId: gaianOrder.orderId,
            orderToken: gaianOrder.orderToken,
            userAddress: devnetWallet.address,
          }),
        });
        const prepData = await prepRes.json();
        if (!prepRes.ok || !prepData.sponsoredTx) {
          throw new Error(prepData.error || "Failed to prepare Candide Kora gasless transaction.");
        }
        const sp = prepData.sponsoredTx as {
          feePayerAddress: string;
          estimatedUserFeeUsdc: string;
          unsignedTransactionBase64: string;
        };
        setLastGasFeeUsdc(sp.estimatedUserFeeUsdc);
        setVerifyMessage(
          `Candide Kora fee: ${sp.estimatedUserFeeUsdc} USDC (0 SOL). Partially signing locally...`
        );

        const partiallySigned = partialSignSponsoredDevnetTx({
          unsignedTransactionBase64: sp.unsignedTransactionBase64,
          wallet: devnetWallet,
          expectedFeePayer: sp.feePayerAddress,
        });

        setVerifyMessage("Submitting to Candide Kora for co-signing & Devnet broadcast...");
        const subRes = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "submitGasless",
            orderId: gaianOrder.orderId,
            orderToken: gaianOrder.orderToken,
            partiallySignedTransaction: partiallySigned,
          }),
        });
        const subData = await subRes.json();
        if (!subRes.ok || !subData.submission?.onChainTxHash) {
          throw new Error(subData.error || "Candide Kora co-sign & broadcast failed.");
        }
        signature = subData.submission.onChainTxHash;
      } else {
        if (!gaianOrder.encodedTransaction) {
          throw new Error("Order did not include an encodedTransaction.");
        }
        setVerifyMessage("Inspecting Devnet transaction & signing locally...");
        signature = await signAndBroadcastDevnetTx({
          encodedTransactionBase64: gaianOrder.encodedTransaction,
          wallet: devnetWallet,
          expectedDepositAddress: gaianOrder.depositAddress,
        });
      }

      setTxHashInput(signature);
      setGaianOrder((prev) => (prev ? { ...prev, txHash: signature } : prev));
      setVerifyMessage(
        `Broadcasted on Devnet (${signature.slice(0, 14)}...). Verifying with Gaian...`
      );
      await new Promise((r) => setTimeout(r, 3500));
      await submitGaianVerification(gaianOrder, signature);
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Failed to sign & broadcast Devnet tx.");
    } finally {
      setSigningAndPaying(false);
    }
  }

  async function handleGaianRefreshStatus() {
    if (!gaianOrder) return;
    setPaymentError(null);
    try {
      const res = await fetch("/api/gaian/sandbox", {
        method: "POST",
        headers: sandboxHeaders(),
        body: JSON.stringify({
          action: "getOrderStatus",
          orderId: gaianOrder.orderId,
          orderToken: gaianOrder.orderToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPaymentError(data.error || "Status check failed");
      } else if (data.status) {
        setGaianOrder((prev) =>
          prev
            ? {
                ...prev,
                status: data.status.status,
                statusLabel: data.status.statusLabel,
                restored: false,
              }
            : prev
        );
      }
    } catch {
      // ignore
    }
  }

  async function connectSolanaWallet() {
    if (!window.solana) {
      setPaymentError(
        "No Solana browser wallet (e.g. Phantom) detected. Use the Built-in Devnet Test Wallet instead."
      );
      return;
    }
    try {
      const resp = await window.solana.connect();
      const addr = resp.publicKey.toString();
      setSolanaAddress(addr);
      setUseBuiltInDevnetWallet(false);
      setPaymentError(null);
      refreshDevnetBalances(addr);
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Solana wallet connection cancelled.");
    }
  }

  async function connectBrowserWallet() {
    if (!window.ethereum) {
      setPaymentError(
        "No EVM browser wallet detected. Use the Simulated Signer below to test the full flow."
      );
      return;
    }
    try {
      const accounts = (await window.ethereum.request({
        method: "eth_requestAccounts",
      })) as string[];
      if (accounts?.[0]) {
        setWalletAddress(accounts[0]);
        setPaymentError(null);
      }
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Wallet connection cancelled.");
    }
  }

  async function handleAuthorizeAndPay(useBrowserWallet: boolean) {
    if (!quote) return;
    setSubmitting(true);
    setPaymentError(null);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const validAfter = String(nowSec - 30);
      const validBefore = String(Math.floor(quote.expiresAt / 1000));
      const nonce = randomBytes32Hex();

      let auth: AuthorizationProof;

      if (useBrowserWallet && window.ethereum && walletAddress) {
        const demoMessage = [
          "BAHTFLOW SIMULATED DEMO ONLY — NO REAL FUNDS CAN MOVE",
          `Quote: ${quote.quoteId}`,
          `THB Amount: ${quote.fiatAmount.toFixed(2)} THB`,
          `Demo ${quote.tokenSymbol}: ${quote.cryptoAmountFormatted} ${quote.tokenSymbol}`,
          `Nonce: ${nonce}`,
        ].join("\n");
        const sig = (await window.ethereum.request({
          method: "personal_sign",
          params: [demoMessage, walletAddress],
        })) as string;

        auth = {
          from: walletAddress,
          to: quote.payToAddress,
          value: quote.cryptoAmountAtomic,
          validAfter,
          validBefore,
          nonce,
          signature: sig,
          signedBy: "BROWSER_WALLET_EIP3009",
        };
      } else {
        auth = {
          from: walletAddress || "0x0000000000000000000000000000000000001234",
          to: quote.payToAddress,
          value: quote.cryptoAmountAtomic,
          validAfter,
          validBefore,
          nonce,
          signature: "0xsim_demo_signature_" + nonce.slice(2, 34),
          signedBy: "SIMULATED_SIGNER",
        };
      }

      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quoteId: quote.quoteId,
          quote,
          merchantLabel:
            parsed.merchantName || parsed.billerId || parsed.proxyValue || "Thai Recipient",
          paymentMechanism: parsed.paymentMechanism,
          auth,
          simulateOutcome,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPaymentError(
          `${data.code ? `[${data.code}] ` : ""}${data.error || "Payment rejected"}`
        );
        if (data.existingPayment) setPaymentResult(data.existingPayment);
      } else {
        setPaymentResult(data.payment);
        setHistory((prev) => [
          data.payment,
          ...prev.filter((p) => p.paymentId !== data.payment.paymentId),
        ]);
      }
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Authorization failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-4 shadow-2xl shadow-black/40 backdrop-blur sm:p-6">
      {/* Provider Mode Selector (Provider-Agnostic) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-950/90 p-2 text-xs">
        <span className="px-2 font-medium text-slate-400">Settlement Rail:</span>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setProviderMode("SIMULATED");
              resetFlowState();
            }}
            className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
              providerMode === "SIMULATED"
                ? "bg-teal-500 text-slate-950 font-semibold"
                : "border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
            }`}
          >
            Simulated Demo
          </button>
          <button
            type="button"
            disabled={!gaianAvailable}
            title={
              gaianAvailable
                ? "Live Gaian Sandbox API (Testnet Only — Production Disabled)"
                : gaianUnavailableReason || "Gaian sandbox credentials not configured on server"
            }
            onClick={() => {
              setProviderMode("GAIAN_SANDBOX_TESTNET");
              setTokenSymbol("USDC");
              setQuote(null);
              setQuoteToken(null);
              setQuoteError(null);
              setPaymentError(null);
              setPaymentResult(null);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition ${
              providerMode === "GAIAN_SANDBOX_TESTNET"
                ? "bg-indigo-500 text-white font-semibold"
                : gaianAvailable
                  ? "border border-indigo-500/40 bg-indigo-950/40 text-indigo-200 hover:bg-indigo-900/50"
                  : "border border-slate-800 bg-slate-900/40 text-slate-500 cursor-not-allowed"
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Gaian Sandbox (Testnet)
            {!gaianAvailable && <span className="text-[10px] opacity-75">· Local Keys Only</span>}
          </button>
        </div>
      </div>

      {/* Mode Banner */}
      <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-950/35 p-3 text-xs text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        {providerMode === "GAIAN_SANDBOX_TESTNET" ? (
          <div>
            <span className="font-semibold text-amber-100">
              Gaian Sandbox Mode (Testnet Only — Production Disabled):
            </span>{" "}
            Uses live <code className="text-amber-100">sandbox.gaian.network</code> QR parsing,
            quotes, and testnet order verification. Fiat THB payout is simulated; zero mainnet funds
            can move.
          </div>
        ) : (
          <div>
            <span className="font-semibold text-amber-100">
              Interactive Prototype (Simulated Mode):
            </span>{" "}
            Camera scanning and EMVCo Thai PromptPay QR parsing run live in your browser. Exchange
            rates, quotes, and THB payouts are{" "}
            <span className="font-semibold text-amber-100">simulated</span> — no real crypto or Thai
            Baht is transferred.
          </div>
        )}
      </div>

      {/* Optional Sandbox Access Code Gate (only when configured on protected preview) */}
      {providerMode === "GAIAN_SANDBOX_TESTNET" && requiresAccessCode && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-500/30 bg-indigo-950/30 p-3 text-xs">
          <KeyRound className="h-4 w-4 shrink-0 text-indigo-300" />
          <span className="font-medium text-indigo-200">Preview Access Code:</span>
          <input
            type="password"
            value={sandboxAccessCode}
            onChange={(e) => setSandboxAccessCode(e.target.value)}
            placeholder="Enter sandbox access code..."
            className="min-w-[160px] flex-1 rounded-lg border border-indigo-500/40 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
          />
        </div>
      )}

      {/* Built-in Devnet Test Wallet & External Solana Wallet Bar */}
      {providerMode === "GAIAN_SANDBOX_TESTNET" && selectedChainId === 101 && (
        <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-3 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-slate-300 font-medium">
              <Wallet className="h-3.5 w-3.5 text-teal-400" />
              <span>
                {useBuiltInDevnetWallet ? "Built-in Devnet Test Wallet" : "External Solana Wallet"}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {faucetAvailable && activeSolanaAddress && (
                <button
                  type="button"
                  disabled={fundingWallet}
                  onClick={handleFundDevnetWallet}
                  className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 bg-teal-950/50 px-2.5 py-1 text-[11px] font-medium text-teal-200 hover:bg-teal-900/50 disabled:opacity-40"
                >
                  <Droplets className="h-3 w-3" />
                  {fundingWallet
                    ? "Funding..."
                    : gasMode === "KORA_GASLESS"
                      ? "Fund USDC Only (0 SOL)"
                      : "Fund SOL + USDC"}
                </button>
              )}
              <button
                type="button"
                onClick={connectSolanaWallet}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
              >
                {solanaAddress ? "Phantom Connected" : "Use Phantom"}
              </button>
              {useBuiltInDevnetWallet && (
                <button
                  type="button"
                  onClick={() => {
                    const fresh = createFreshDevnetWallet();
                    setDevnetWallet(fresh);
                    setDevnetBalances({ sol: 0, usdc: 0 });
                    setGaianOrder(null);
                    setQuote(null);
                    setPaymentError(null);
                    setVerifyMessage(null);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  New 0-SOL Wallet
                </button>
              )}
              {!useBuiltInDevnetWallet && devnetWallet && (
                <button
                  type="button"
                  onClick={() => {
                    setUseBuiltInDevnetWallet(true);
                    refreshDevnetBalances(devnetWallet.address);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  Use Built-in
                </button>
              )}
            </div>
          </div>
          {activeSolanaAddress && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span className="font-mono text-slate-300 break-all">{activeSolanaAddress}</span>
              <span className="font-mono text-teal-300">
                {devnetBalances
                  ? `${devnetBalances.usdc.toFixed(2)} USDC · ${devnetBalances.sol.toFixed(4)} SOL`
                  : "Checking balance..."}
              </span>
            </div>
          )}

          {/* Provider-Agnostic Gas Mode Toggle (0-SOL Kora Gasless vs Native SOL) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <Zap className="h-3 w-3 text-amber-400" />
              Gas Mode:
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setGasMode("KORA_GASLESS")}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  gasMode === "KORA_GASLESS"
                    ? "bg-amber-400 text-slate-950 font-semibold"
                    : "border border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
                }`}
              >
                0-SOL Gasless (Candide Kora)
              </button>
              <button
                type="button"
                onClick={() => setGasMode("NATIVE_SOL")}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  gasMode === "NATIVE_SOL"
                    ? "bg-slate-200 text-slate-950 font-semibold"
                    : "border border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
                }`}
              >
                Standard (Native SOL)
              </button>
            </div>
          </div>
          {paymentError && !quote && (
            <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
              {paymentError}
            </p>
          )}
        </div>
      )}

      {/* Interrupted Session Recovery Banner */}
      {providerMode === "GAIAN_SANDBOX_TESTNET" && gaianOrder?.restored && !quote && (
        <div className="mb-4 rounded-2xl border border-indigo-500/40 bg-indigo-950/40 p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-indigo-200">
              Recovered Sandbox Order: {gaianOrder.orderId.slice(0, 12)}...
            </span>
            <span className="rounded-full border border-indigo-400/40 bg-indigo-950 px-2 py-0.5 font-mono text-[11px] text-indigo-200">
              {gaianOrder.status} · {gaianOrder.statusLabel}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleGaianRefreshStatus}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-400"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh Status
            </button>
            <button
              type="button"
              onClick={() => setGaianOrder(null)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-1 text-xs font-medium">
        <button
          type="button"
          onClick={() => setActiveTab("pay")}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 transition ${
            activeTab === "pay"
              ? "bg-teal-500 text-slate-950 font-semibold"
              : "text-slate-400 hover:text-white"
          }`}
        >
          <QrCode className="h-3.5 w-3.5" />
          Scan &amp; Pay
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("history")}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 transition ${
            activeTab === "history"
              ? "bg-teal-500 text-slate-950 font-semibold"
              : "text-slate-400 hover:text-white"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Demo History ({history.length})
        </button>
      </div>

      {activeTab === "pay" ? (
        <div className="space-y-4">
          {/* Step 1: Scan or Select Thai QR */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">
                1. Scan or Load Thai PromptPay QR
              </h3>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-950/50 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                Live Parser
              </span>
            </div>

            <QrCameraScanner
              onScan={(txt) => {
                setRawQr(txt);
                resetFlowState();
              }}
            />

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {fixtures.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => {
                    setRawQr(fx.qr);
                    if (fx.suggestedAmountThb) setManualAmountThb(String(fx.suggestedAmountThb));
                    resetFlowState();
                  }}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    rawQr === fx.qr
                      ? "border-teal-500/70 bg-teal-950/40 text-teal-100"
                      : "border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="font-medium">{fx.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{fx.description}</div>
                </button>
              ))}
            </div>

            <textarea
              value={rawQr}
              onChange={(e) => {
                setRawQr(e.target.value);
                resetFlowState();
              }}
              rows={2}
              placeholder="Paste any raw EMVCo Thailand PromptPay QR payload..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] text-slate-200 focus:border-teal-500 focus:outline-none"
            />

            {/* Parsed Result */}
            <div className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                    parsed.validCrc
                      ? "bg-emerald-950 text-emerald-300 border border-emerald-500/30"
                      : "bg-rose-950 text-rose-300 border border-rose-500/30"
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {parsed.validCrc ? "CRC16 Valid" : "Invalid CRC16"}
                </span>
                <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-200">
                  {parsed.paymentMechanism}
                </span>
                <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300">
                  {parsed.initiationMode} QR
                </span>
                <span className="rounded-full border border-amber-500/30 bg-amber-950/40 px-2 py-0.5 text-amber-200">
                  {parsed.merchantIdentityStatus}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
                <div>
                  <span className="text-slate-500">Merchant:</span>{" "}
                  {gaianParsed?.beneficiaryName || parsed.merchantName || "—"}
                </div>
                <div>
                  <span className="text-slate-500">Biller / Proxy:</span>{" "}
                  <span className="font-mono">{parsed.billerId || parsed.proxyValue || "—"}</span>
                </div>
              </div>

              {gaianParsed && (
                <p className="text-[11px] text-indigo-300">
                  Gaian Sandbox Parse: provider={gaianParsed.qrProvider}, beneficiary=
                  {gaianParsed.beneficiaryName || "—"} (sandbox mock)
                </p>
              )}

              {parsed.errors.map((e, i) => (
                <p key={i} className="text-rose-400">
                  Error: {e}
                </p>
              ))}
              {parsed.warnings.map((w, i) => (
                <p key={i} className="text-amber-300/90">
                  Note: {w}
                </p>
              ))}

              {providerMode === "SIMULATED" &&
                parsed.paymentMechanism === "TAG_29_CREDIT_TRANSFER" && (
                  <label className="flex items-center gap-2 pt-1 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={allowTag29Preview}
                      onChange={(e) => setAllowTag29Preview(e.target.checked)}
                      className="rounded border-slate-600 accent-teal-500"
                    />
                    Allow Tag 29 (Personal / Small Merchant QR) in simulated demo
                  </label>
                )}
            </div>
          </div>

          {/* Step 2: Funding Source, Route & Quote */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">2. Amount &amp; Funding Method</h3>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  providerMode === "GAIAN_SANDBOX_TESTNET"
                    ? "border-indigo-500/40 bg-indigo-950/50 text-indigo-200"
                    : "border-amber-500/30 bg-amber-950/40 text-amber-300"
                }`}
              >
                {providerMode === "GAIAN_SANDBOX_TESTNET"
                  ? "Gaian Sandbox Quote"
                  : "Simulated Quote"}
              </span>
            </div>

            {/* Chain-Agnostic Route Selector (Gaian Sandbox Mode) */}
            {providerMode === "GAIAN_SANDBOX_TESTNET" && gaianRoutes.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <span className="text-slate-400">Testnet Route (Chain-Agnostic):</span>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {gaianRoutes.map((rt) => (
                    <button
                      key={rt.chainId}
                      type="button"
                      onClick={() => {
                        setSelectedChainId(rt.chainId);
                        setQuote(null);
                        setGaianOrder(null);
                      }}
                      className={`rounded-xl border px-2.5 py-2 text-left transition ${
                        selectedChainId === rt.chainId
                          ? "border-indigo-500 bg-indigo-950/50 text-indigo-100"
                          : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      <div className="font-medium">{rt.label}</div>
                      <div className="text-[10px] opacity-80">
                        {rt.sandboxVerified ? "Verified Route" : "Quote Only"}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Funding Method Selector */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(["USDC", "USDT"] as const).map((sym) => {
                const disabledInSandbox =
                  providerMode === "GAIAN_SANDBOX_TESTNET" && sym === "USDT";
                return (
                  <button
                    key={sym}
                    type="button"
                    disabled={disabledInSandbox}
                    title={
                      disabledInSandbox
                        ? "USDT is disabled in Gaian sandbox (Solana maps USDT to Devnet USDC; EVM rejects USDT)"
                        : undefined
                    }
                    onClick={() => {
                      setTokenSymbol(sym);
                      setQuote(null);
                    }}
                    className={`rounded-xl border px-3 py-2 text-center font-medium transition ${
                      tokenSymbol === sym
                        ? "border-teal-500 bg-teal-950/50 text-teal-200"
                        : disabledInSandbox
                          ? "border-slate-800/60 bg-slate-900/30 text-slate-600 cursor-not-allowed"
                          : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    {sym}
                    <span className="block text-[10px] text-slate-400">
                      {disabledInSandbox ? "Sandbox N/A" : "Stablecoin"}
                    </span>
                  </button>
                );
              })}
              <div
                title="Planned future funding method"
                className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/40 px-2 py-2 text-center text-slate-500"
              >
                <span className="inline-flex items-center gap-1 font-medium">
                  <CreditCard className="h-3 w-3" />
                  Card
                </span>
                <span className="text-[10px] text-slate-500">Future Roadmap</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative flex-1">
                <span className="absolute left-3 top-2.5 text-sm font-semibold text-slate-400">
                  ฿
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  disabled={parsed.amountThb !== null}
                  value={parsed.amountThb !== null ? parsed.amountThb : manualAmountThb}
                  onChange={(e) => {
                    setManualAmountThb(e.target.value);
                    setQuote(null);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-8 pr-14 text-sm font-semibold text-white disabled:opacity-60 focus:border-teal-500 focus:outline-none"
                />
                <span className="absolute right-3 top-3 text-xs text-slate-400">THB</span>
              </div>
              <button
                type="button"
                onClick={handleGetQuote}
                disabled={loadingQuote || !parsed.validCrc || !parsed.isThailandThb}
                className="rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-40 transition"
              >
                {loadingQuote ? "Quoting..." : "Get Quote"}
              </button>
            </div>

            {quoteError && (
              <p className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                {quoteError}
              </p>
            )}

            {quote && (
              <div className="rounded-xl border border-teal-500/30 bg-slate-900/90 p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-teal-300">
                    {quote.isTestnet ? "GAIAN SANDBOX QUOTE" : "SIMULATED QUOTE"} ·{" "}
                    {quote.network}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-mono ${
                      quoteExpired ? "text-rose-400" : "text-emerald-300"
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {quoteExpired ? "EXPIRED" : `${quoteRemainingSec}s left`}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 border-t border-slate-800 pt-2">
                  <span className="text-slate-400">Recipient Gets (THB)</span>
                  <span className="text-right font-semibold text-white">
                    ฿{quote.fiatAmount.toFixed(2)} THB
                  </span>
                  <span className="text-slate-400">Exchange Rate</span>
                  <span className="text-right text-slate-200">
                    1 USD = {quote.exchangeRateThbPerUsd} THB
                  </span>
                  <span className="text-slate-400">
                    Provider Fees ({(quote.providerFeeBps / 100).toFixed(2)}%)
                  </span>
                  <span className="text-right text-slate-200">
                    ${quote.providerFeeUsd.toFixed(4)} {quote.tokenSymbol}
                  </span>
                  <span className="border-t border-slate-800 pt-1.5 font-semibold text-white">
                    Total {quote.isTestnet ? "Testnet Debit" : "Simulated Debit"}
                  </span>
                  <span className="border-t border-slate-800 pt-1.5 text-right font-bold text-teal-300">
                    {quote.cryptoAmountFormatted} {quote.tokenSymbol}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Step 3A: Gaian Sandbox Order + On-Chain Verify + Status Polling */}
          {quote && providerMode === "GAIAN_SANDBOX_TESTNET" && (
            <div className="rounded-2xl border border-indigo-500/30 bg-slate-950/80 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  3. Gaian Sandbox Order &amp; Verification (Testnet Only)
                </h3>
                {selectedChainId === 101 && (
                  <button
                    type="button"
                    onClick={connectSolanaWallet}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    {solanaAddress
                      ? `${solanaAddress.slice(0, 4)}...${solanaAddress.slice(-4)}`
                      : "Connect Solana Wallet"}
                  </button>
                )}
              </div>

              {!gaianOrder ? (
                <button
                  type="button"
                  disabled={submitting || quoteExpired}
                  onClick={handleGaianPlaceOrder}
                  className="w-full rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-40 transition"
                >
                  {submitting ? "Creating Sandbox Order..." : "Place Gaian Sandbox Order"}
                </button>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-indigo-300">
                        Order {gaianOrder.orderId.slice(0, 12)}...
                      </span>
                      <span className="rounded-full border border-indigo-500/40 bg-indigo-950 px-2 py-0.5 font-mono text-[11px] text-indigo-200">
                        {gaianOrder.status} · {gaianOrder.statusLabel}
                      </span>
                    </div>
                    <p className="text-slate-400">
                      Deposit Address:{" "}
                      <span className="font-mono text-slate-200 break-all">
                        {gaianOrder.depositAddress}
                      </span>
                    </p>
                    <p className="text-slate-400">
                      Exact Amount:{" "}
                      <span className="font-mono font-semibold text-teal-300">
                        {gaianOrder.settlementAmount} {gaianOrder.settlementCurrency}
                      </span>{" "}
                      ({gaianOrder.settlementAmountBaseUnits} base units)
                    </p>
                  </div>

                  {/* Direct In-Browser Devnet Sign & Pay (0-SOL Candide Kora or Native SOL) */}
                  {selectedChainId === 101 &&
                    useBuiltInDevnetWallet &&
                    devnetWallet &&
                    !TERMINAL_GAIAN_STATUSES.has(gaianOrder.status) && (
                      <button
                        type="button"
                        disabled={signingAndPaying || submitting}
                        onClick={handleSignAndPayDevnet}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-40 transition"
                      >
                        {gasMode === "KORA_GASLESS" ? (
                          <Zap className="h-4 w-4" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                        {signingAndPaying
                          ? gasMode === "KORA_GASLESS"
                            ? "Sponsoring via Candide Kora (0 SOL)..."
                            : "Signing & Broadcasting on Devnet..."
                          : gasMode === "KORA_GASLESS"
                            ? `Sign & Pay Gasless · ${gaianOrder.settlementAmount} USDC (0 SOL)`
                            : `Sign & Pay ${gaianOrder.settlementAmount} ${gaianOrder.settlementCurrency} (Devnet)`}
                      </button>
                    )}

                  {lastGasFeeUsdc && (
                    <p className="text-[11px] text-amber-200/90">
                      Candide Kora managed gas fee: <span className="font-mono">{lastGasFeeUsdc} USDC</span> (0.0000 SOL used)
                    </p>
                  )}

                  {gaianOrder.status === 10 && (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3 py-2.5 text-emerald-200 font-medium">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      Sandbox Payment Completed (Status 10 — Simulated PromptPay THB Settled)
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={txHashInput}
                      onChange={(e) => setTxHashInput(e.target.value)}
                      placeholder="Paste testnet transaction signature / hash..."
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={submitting || !txHashInput.trim()}
                      onClick={handleGaianVerifyOrder}
                      className="rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-40"
                    >
                      Verify Tx
                    </button>
                    <button
                      type="button"
                      onClick={handleGaianRefreshStatus}
                      title="Poll order status"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-slate-200 hover:bg-slate-800"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${pollingOrder ? "animate-spin text-teal-400" : ""}`}
                      />
                    </button>
                  </div>

                  {verifyMessage && (
                    <p className="rounded-xl border border-indigo-500/30 bg-indigo-950/40 px-3 py-2 text-indigo-200">
                      {verifyMessage}
                    </p>
                  )}
                </div>
              )}

              {paymentError && (
                <p className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200 break-words">
                  {paymentError}
                </p>
              )}
            </div>
          )}

          {/* Step 3B: Simulated Checkout Confirmation */}
          {quote && providerMode === "SIMULATED" && (
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">3. Confirm Simulated Payment</h3>
                <button
                  type="button"
                  onClick={connectBrowserWallet}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  {walletAddress
                    ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`
                    : "Optional: Connect Wallet"}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-400">Demo outcome:</span>
                {(
                  [
                    ["SETTLED", "Settled"],
                    ["AMBIGUOUS", "Pending / Timeout"],
                    ["FAILED_AFTER_ONCHAIN", "Failed Payout"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSimulateOutcome(val)}
                    className={`rounded-lg border px-2 py-1 text-[11px] transition ${
                      simulateOutcome === val
                        ? "border-teal-500 bg-teal-950/60 text-teal-200"
                        : "border-slate-800 bg-slate-900 text-slate-400"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={submitting || quoteExpired}
                  onClick={() => handleAuthorizeAndPay(false)}
                  className="flex-1 rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-40 transition"
                >
                  {submitting
                    ? "Simulating Payment..."
                    : "Simulate Scan-to-Pay (No Funds Moved)"}
                </button>
                {walletAddress && (
                  <button
                    type="button"
                    disabled={submitting || quoteExpired}
                    onClick={() => handleAuthorizeAndPay(true)}
                    className="flex-1 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-4 py-2.5 text-sm font-semibold text-emerald-200 hover:bg-emerald-900/60 disabled:opacity-40 transition"
                  >
                    Sign Demo Message with Wallet
                  </button>
                )}
              </div>

              {paymentError && (
                <p className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200 break-words">
                  {paymentError}
                </p>
              )}
            </div>
          )}

          {/* Step 4: Two-Stage Settlement Status (Simulated) */}
          {paymentResult && providerMode === "SIMULATED" && (
            <div className="rounded-2xl border border-slate-700 bg-slate-950 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  4. Two-Stage Settlement Receipt
                </h3>
                <span className="rounded-full border border-amber-500/40 bg-amber-950 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  SIMULATED — NO REAL TRANSFER
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Stage 1: Stablecoin Leg
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-400 break-all">
                    {paymentResult.onChainTxHash || "Not submitted"}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                  <div
                    className={`flex items-center gap-1.5 font-semibold ${
                      paymentResult.status === "MERCHANT_SETTLED"
                        ? "text-emerald-300"
                        : paymentResult.status === "SETTLEMENT_AMBIGUOUS"
                          ? "text-amber-300"
                          : "text-rose-300"
                    }`}
                  >
                    {paymentResult.status === "MERCHANT_SETTLED" ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : paymentResult.status === "SETTLEMENT_AMBIGUOUS" ? (
                      <Clock className="h-4 w-4" />
                    ) : (
                      <XCircle className="h-4 w-4" />
                    )}
                    Stage 2: PromptPay THB Payout
                  </div>
                  <p className="mt-1 text-[11px] text-slate-300">
                    Status:{" "}
                    <span className="font-mono font-semibold">{paymentResult.status}</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                    Ref: {paymentResult.merchantSettlementRef || "NOT CONFIRMED"}
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-300">{paymentResult.statusMessage}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Simulated Session History</h3>
            <span className="text-[11px] text-slate-400">Prototype ledger only</span>
          </div>
          {history.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
              No simulated payments yet. Run a scan-to-pay flow in the demo tab to inspect the
              two-stage receipt lifecycle.
            </p>
          ) : (
            <div className="space-y-2">
              {history.map((item) => (
                <div
                  key={item.paymentId}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{item.merchantLabel}</span>
                    <span className="font-mono text-[11px] text-teal-300">{item.status}</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span>
                      ฿{item.fiatAmountThb.toFixed(2)} THB ({item.cryptoAmountFormatted}{" "}
                      {item.tokenSymbol})
                    </span>
                    <span className="font-mono text-[10px]">{item.paymentMechanism}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
