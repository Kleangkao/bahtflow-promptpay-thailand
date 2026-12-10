"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ImagePlus,
  Plus,
  QrCode,
  Settings,
  X,
} from "lucide-react";
import {
  getThaiQrFixtures,
  parseThaiPromptPayQr,
  type ParsedPromptPayQr,
} from "@/lib/promptpay";
import type { NormalizedQuote } from "@/lib/providers/types";
import type { NormalizedOnRampQuote, OnRampPaymentMethod } from "@/lib/onramp/types";
import {
  fetchDevnetBalances,
  loadOrCreateDevnetWallet,
  partialSignSponsoredDevnetTx,
  type LocalDevnetWallet,
} from "@/lib/devnet-wallet";

type Screen =
  | "welcome"
  | "home"
  | "scan"
  | "amount"
  | "confirm"
  | "paid"
  | "topup";

interface RecentItem {
  id: string;
  emoji: string;
  merchant: string;
  amountThb: number;
  amountUsd: number;
  timeLabel: string;
  ref: string;
}

const INITIAL_RECENTS: RecentItem[] = [
  {
    id: "r1",
    emoji: "☕",
    merchant: "Sukhumvit Roasters",
    amountThb: 85,
    amountUsd: 2.52,
    timeLabel: "Today",
    ref: "BF-8F2A",
  },
  {
    id: "r2",
    emoji: "🍜",
    merchant: "Silom Noodle House",
    amountThb: 120,
    amountUsd: 3.55,
    timeLabel: "Yesterday",
    ref: "BF-4C19",
  },
  {
    id: "r3",
    emoji: "🥭",
    merchant: "Mae Varee Mango",
    amountThb: 150,
    amountUsd: 4.44,
    timeLabel: "Yesterday",
    ref: "BF-9E03",
  },
];

const QUICK_THB = [50, 100, 200, 500];
const TOPUP_USD = [20, 50, 100];

export function BahtFlowApp() {
  const fixtures = useMemo(() => getThaiQrFixtures(), []);
  const [screen, setScreen] = useState<Screen>("welcome");

  // Quiet developer/sandbox settings (hidden inside gear drawer)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [useSandboxRail, setUseSandboxRail] = useState(false);
  const [gaianAvailable, setGaianAvailable] = useState(false);
  const [requiresAccessCode, setRequiresAccessCode] = useState(false);
  const [accessCode, setAccessCode] = useState("");
  const [devnetWallet, setDevnetWallet] = useState<LocalDevnetWallet | null>(null);
  const [devnetUsdc, setDevnetUsdc] = useState<number | null>(null);

  // Consumer state
  const [simBalanceUsd, setSimBalanceUsd] = useState(94.5);
  const [recents, setRecents] = useState<RecentItem[]>(INITIAL_RECENTS);

  // Active payment flow state
  const [rawQr, setRawQr] = useState("");
  const [parsedQr, setParsedQr] = useState<ParsedPromptPayQr | null>(null);
  const [amountThb, setAmountThb] = useState<number>(120);
  const [amountText, setAmountText] = useState<string>("120");
  const [quote, setQuote] = useState<NormalizedQuote | null>(null);
  const [quoteToken, setQuoteToken] = useState<string | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payStatusText, setPayStatusText] = useState("Paying...");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [paidReceipt, setPaidReceipt] = useState<{
    merchant: string;
    amountThb: number;
    amountUsd: number;
    ref: string;
    time: string;
    modeLabel: string;
  } | null>(null);

  // Camera scanner state
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Add Money (Top-Up) state
  const [topUpAmount, setTopUpAmount] = useState<number>(50);
  const [topUpMethod, setTopUpMethod] = useState<"CARD" | "BANK_TRANSFER" | "DEPOSIT">("CARD");
  const [topUpQuote, setTopUpQuote] = useState<NormalizedOnRampQuote | null>(null);
  const [loadingTopUp, setLoadingTopUp] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [topUpBanner, setTopUpBanner] = useState<string | null>(null);

  // Discover server capabilities quietly
  useEffect(() => {
    fetch("/api/providers")
      .then((r) => r.json())
      .then((d) => {
        const g = d?.providers?.find(
          (p: { mode: string }) => p.mode === "GAIAN_SANDBOX_TESTNET"
        );
        if (g) {
          setGaianAvailable(Boolean(g.available));
          setRequiresAccessCode(Boolean(g.requiresAccessCode));
        }
      })
      .catch(() => {});

    const w = loadOrCreateDevnetWallet();
    setDevnetWallet(w);
    fetchDevnetBalances(w.address)
      .then((b) => setDevnetUsdc(b.usdc))
      .catch(() => {});
  }, []);

  const displayedBalanceUsd = useSandboxRail && devnetUsdc !== null ? devnetUsdc : simBalanceUsd;
  const approxThbBalance = Math.round(displayedBalanceUsd * 33.77);

  const sandboxHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (accessCode.trim()) h["x-sandbox-access"] = accessCode.trim();
    return h;
  }, [accessCode]);

  const stopCamera = useCallback(async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // ignore cleanup errors
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const fetchPaymentQuote = useCallback(
    async (qrStr: string, thb: number) => {
      setLoadingQuote(true);
      setErrorMsg(null);
      setQuote(null);
      setQuoteToken(null);
      try {
        if (useSandboxRail && gaianAvailable) {
          const res = await fetch("/api/gaian/sandbox", {
            method: "POST",
            headers: sandboxHeaders(),
            body: JSON.stringify({
              action: "quote",
              qrCode: qrStr,
              amountThb: thb,
              chainId: 101,
              tokenSymbol: "USDC",
              fromAddress: devnetWallet?.address,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            setErrorMsg(data.error || "Could not get quote.");
          } else {
            setQuote(data.quote);
            setQuoteToken(data.quoteToken ?? null);
          }
        } else {
          const res = await fetch("/api/quotes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              qrCode: qrStr,
              amountThb: thb,
              allowTag29Preview: true,
              tokenSymbol: "USDC",
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            setErrorMsg(data.error || "Could not get quote.");
          } else {
            setQuote(data.quote);
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Network error");
      } finally {
        setLoadingQuote(false);
      }
    },
    [useSandboxRail, gaianAvailable, sandboxHeaders, devnetWallet]
  );

  const handleQrDetected = useCallback(
    async (qrPayload: string) => {
      await stopCamera();
      const parsed = parseThaiPromptPayQr(qrPayload);
      if (!parsed.validCrc || !parsed.isThailandThb) {
        setCameraError("That doesn't look like a valid Thai PromptPay QR.");
        return;
      }
      setCameraError(null);
      setErrorMsg(null);
      setRawQr(qrPayload);
      setParsedQr(parsed);
      setShowDetails(false);

      if (parsed.amountThb && parsed.amountThb > 0) {
        setAmountThb(parsed.amountThb);
        setAmountText(String(parsed.amountThb));
        setScreen("confirm");
        await fetchPaymentQuote(qrPayload, parsed.amountThb);
      } else {
        setAmountThb(100);
        setAmountText("100");
        setScreen("amount");
      }
    },
    [stopCamera, fetchPaymentQuote]
  );

  // Start/stop camera when entering/leaving scan screen
  useEffect(() => {
    if (screen !== "scan") {
      stopCamera();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const scanner = new Html5Qrcode("bf-app-qr-reader");
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            handleQrDetected(decoded);
          },
          () => {}
        );
        if (!cancelled) setCameraActive(true);
      } catch {
        if (!cancelled) {
          setCameraActive(false);
          setCameraError("Camera preview unavailable — upload a QR photo or pick a sample below.");
        }
      }
    })();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [screen, handleQrDetected, stopCamera]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("bf-app-qr-file-tmp");
      const decoded = await scanner.scanFile(file, true);
      scanner.clear();
      await handleQrDetected(decoded);
    } catch {
      setCameraError("Could not read a PromptPay QR from that image.");
    }
  }

  async function handleConfirmAmount() {
    if (!rawQr || amountThb <= 0) return;
    setScreen("confirm");
    await fetchPaymentQuote(rawQr, amountThb);
  }

  async function handlePayNow() {
    if (!quote || !parsedQr) return;
    setPaying(true);
    setErrorMsg(null);
    setPayStatusText("Paying...");
    const merchant =
      quote.beneficiaryName ||
      parsedQr.merchantName ||
      parsedQr.billerId ||
      "Thai Merchant";

    try {
      if (useSandboxRail && gaianAvailable && quoteToken && devnetWallet) {
        // 1. Place order
        const oRes = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "placeOrder",
            quoteId: quote.quoteId,
            quoteToken,
          }),
        });
        const oData = await oRes.json();
        if (!oRes.ok || !oData.order) {
          throw new Error(oData.error || "Could not create order.");
        }

        // 2. Prepare 0-SOL sponsored transfer via Candide Kora
        setPayStatusText("Confirming...");
        const pRes = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "prepareGasless",
            orderId: oData.order.orderId,
            orderToken: oData.orderToken,
            userAddress: devnetWallet.address,
          }),
        });
        const pData = await pRes.json();
        if (!pRes.ok || !pData.sponsoredTx) {
          throw new Error(pData.error || "Could not prepare payment.");
        }

        // 3. Partial sign & broadcast
        const partiallySigned = partialSignSponsoredDevnetTx({
          unsignedTransactionBase64: pData.sponsoredTx.unsignedTransactionBase64,
          wallet: devnetWallet,
          expectedFeePayer: pData.sponsoredTx.feePayerAddress,
        });
        const sRes = await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "submitGasless",
            orderId: oData.order.orderId,
            orderToken: oData.orderToken,
            partiallySignedTransaction: partiallySigned,
          }),
        });
        const sData = await sRes.json();
        if (!sRes.ok || !sData.submission?.onChainTxHash) {
          throw new Error(sData.error || "Payment broadcast failed.");
        }

        // 4. Verify & poll to completed
        setPayStatusText("Finishing PromptPay...");
        await new Promise((r) => setTimeout(r, 3500));
        await fetch("/api/gaian/sandbox", {
          method: "POST",
          headers: sandboxHeaders(),
          body: JSON.stringify({
            action: "verifyOrder",
            orderId: oData.order.orderId,
            orderToken: oData.orderToken,
            transactionHash: sData.submission.onChainTxHash,
          }),
        });

        let completed = false;
        for (let i = 0; i < 8; i++) {
          const stRes = await fetch("/api/gaian/sandbox", {
            method: "POST",
            headers: sandboxHeaders(),
            body: JSON.stringify({
              action: "getOrderStatus",
              orderId: oData.order.orderId,
              orderToken: oData.orderToken,
            }),
          });
          const stData = await stRes.json();
          if (stData.status?.status === 10) {
            completed = true;
            break;
          }
          if ([20, 21, 22].includes(stData.status?.status)) {
            throw new Error(`Payment did not complete (${stData.status.statusLabel}).`);
          }
          await new Promise((r) => setTimeout(r, 3000));
        }

        const usdSpent = Number.parseFloat(quote.cryptoAmountFormatted);
        fetchDevnetBalances(devnetWallet.address)
          .then((b) => setDevnetUsdc(b.usdc))
          .catch(() => {});

        const ref = `BF-${oData.order.orderId.slice(0, 6).toUpperCase()}`;
        const nowStr = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        setPaidReceipt({
          merchant,
          amountThb: quote.fiatAmount,
          amountUsd: usdSpent,
          ref,
          time: `Today, ${nowStr}`,
          modeLabel: completed ? "Testnet Sandbox" : "Processing",
        });
        setRecents((prev) => [
          {
            id: oData.order.orderId,
            emoji: "✨",
            merchant,
            amountThb: quote.fiatAmount,
            amountUsd: usdSpent,
            timeLabel: "Just now",
            ref,
          },
          ...prev,
        ]);
        setScreen("paid");
      } else {
        // Instant simulated payment (default public mode)
        const nowSec = Math.floor(Date.now() / 1000);
        const nonceBytes = new Uint8Array(32);
        crypto.getRandomValues(nonceBytes);
        const nonce =
          "0x" + Array.from(nonceBytes).map((b) => b.toString(16).padStart(2, "0")).join("");

        const res = await fetch("/api/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quoteId: quote.quoteId,
            quote,
            merchantLabel: merchant,
            paymentMechanism: parsedQr.paymentMechanism,
            simulateOutcome: "SETTLED",
            auth: {
              from: "0x0000000000000000000000000000000000001234",
              to: quote.payToAddress,
              value: quote.cryptoAmountAtomic,
              validAfter: String(nowSec - 30),
              validBefore: String(Math.floor(quote.expiresAt / 1000)),
              nonce,
              signature: "0xsim_" + nonce.slice(2, 34),
              signedBy: "SIMULATED_SIGNER",
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Payment could not be completed.");
        }

        const usdSpent = Number.parseFloat(quote.cryptoAmountFormatted);
        setSimBalanceUsd((b) => Math.max(0, Number((b - usdSpent).toFixed(2))));
        const ref = `BF-${(data.payment?.merchantSettlementRef || "DEMO").slice(-4).toUpperCase()}`;
        const nowStr = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        setPaidReceipt({
          merchant,
          amountThb: quote.fiatAmount,
          amountUsd: usdSpent,
          ref,
          time: `Today, ${nowStr}`,
          modeLabel: "Demo Preview",
        });
        setRecents((prev) => [
          {
            id: data.payment?.paymentId || String(Date.now()),
            emoji: "✨",
            merchant,
            amountThb: quote.fiatAmount,
            amountUsd: usdSpent,
            timeLabel: "Just now",
            ref,
          },
          ...prev,
        ]);
        setScreen("paid");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Payment failed.");
    } finally {
      setPaying(false);
    }
  }

  // Fetch live top-up quote when on Add Money screen
  useEffect(() => {
    if (screen !== "topup" || topUpMethod === "DEPOSIT") {
      setTopUpQuote(null);
      return;
    }
    let cancelled = false;
    setLoadingTopUp(true);
    setTopUpBanner(null);
    const method: OnRampPaymentMethod = topUpMethod === "CARD" ? "CARD" : "BANK_TRANSFER";
    fetch("/api/onramp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "quotes",
        fiatCurrency: "USD",
        fiatAmount: topUpAmount,
        chain: "solana",
        paymentMethod: method,
        country: "US",
      }),
    })
      .then((r) => r.json())
      .then((d: { quotes?: NormalizedOnRampQuote[] }) => {
        if (cancelled) return;
        const best = (d.quotes ?? []).find((q) => q.available && q.usdcReceived !== null) ?? null;
        setTopUpQuote(best);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingTopUp(false);
      });
    return () => {
      cancelled = true;
    };
  }, [screen, topUpAmount, topUpMethod]);

  function handleDemoTopUp() {
    if (topUpMethod === "DEPOSIT") {
      if (devnetWallet) {
        navigator.clipboard?.writeText(devnetWallet.address).catch(() => {});
        setCopiedAddr(true);
        setTimeout(() => setCopiedAddr(false), 2000);
      }
      return;
    }
    const added = topUpQuote?.usdcReceived ?? topUpAmount;
    setSimBalanceUsd((b) => Number((b + added).toFixed(2)));
    setTopUpBanner(`Added $${added.toFixed(2)} to your demo balance.`);
    setTimeout(() => {
      setTopUpBanner(null);
      setScreen("home");
    }, 900);
  }

  const merchantLabel =
    quote?.beneficiaryName ||
    parsedQr?.merchantName ||
    parsedQr?.billerId ||
    "Thai Merchant";

  return (
    <div className="min-h-screen bg-[#FAF9F2] text-[#111111] selection:bg-[#FFDD00]/40">
      <div className="mx-auto flex min-h-screen w-full max-w-[430px] flex-col px-5 py-6">
        {/* Hidden element for file QR decoding */}
        <div id="bf-app-qr-file-tmp" className="hidden" />

        {/* SCREEN 1 — WELCOME */}
        {screen === "welcome" && (
          <div className="flex flex-1 flex-col justify-between py-6">
            <div className="flex items-center justify-between">
              <span className="text-lg font-bold tracking-tight text-[#111111]">BahtFlow</span>
              <span className="rounded-full bg-white px-3 py-1 text-[11px] font-medium text-[#6B7280] shadow-sm ring-1 ring-black/5">
                Thailand
              </span>
            </div>

            <div className="my-8 space-y-6 text-center">
              {/* Floating Buy Me a Coffee-style micro-cards */}
              <div className="mx-auto flex max-w-[300px] flex-col items-center gap-2.5">
                <div className="flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3 text-left shadow-[0_10px_30px_rgba(0,0,0,0.05)] ring-1 ring-black/5 -rotate-1">
                  <div className="flex items-center gap-2.5">
                    <span className="text-lg">🍜</span>
                    <div>
                      <p className="text-xs font-semibold text-[#111111]">Pad Thai Stall</p>
                      <p className="text-[11px] text-[#6B7280]">PromptPay QR</p>
                    </div>
                  </div>
                  <span className="font-semibold tabular-nums text-xs text-[#111111]">฿60</span>
                </div>
                <div className="flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3 text-left shadow-[0_10px_30px_rgba(0,0,0,0.05)] ring-1 ring-black/5 rotate-1">
                  <div className="flex items-center gap-2.5">
                    <span className="text-lg">☕</span>
                    <div>
                      <p className="text-xs font-semibold text-[#111111]">Sukhumvit Roasters</p>
                      <p className="text-[11px] text-[#10B981] font-medium">✓ Paid in 3s</p>
                    </div>
                  </div>
                  <span className="font-semibold tabular-nums text-xs text-[#111111]">฿85</span>
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                <h1 className="text-3xl font-bold tracking-tight text-[#111111] leading-tight">
                  Pay any Thai QR like a local.
                </h1>
                <p className="mx-auto max-w-[290px] text-sm text-[#6B7280]">
                  Scan PromptPay. Pay from your USD balance.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setScreen("home")}
                className="w-full rounded-full bg-[#FFDD00] py-4 text-base font-bold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.35)] transition hover:brightness-95 active:scale-[0.99]"
              >
                Get started
              </button>
              <p className="text-center text-xs text-[#6B7280]">
                Takes less than a minute · No Thai bank needed
              </p>
            </div>
          </div>
        )}

        {/* SCREEN 2 — HOME */}
        {screen === "home" && (
          <div className="flex flex-1 flex-col justify-between gap-5">
            <div className="space-y-5">
              {/* Top Bar */}
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold tracking-tight text-[#111111]">BahtFlow</span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="Settings"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#4B5563] shadow-sm ring-1 ring-black/5 hover:text-[#111111]"
                >
                  <Settings className="h-4 w-4" />
                </button>
              </div>

              {/* Hero Balance Card */}
              <div className="rounded-3xl bg-white p-6 shadow-[0_12px_36px_rgba(0,0,0,0.05)] ring-1 ring-black/5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                      Your balance
                    </p>
                    <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums text-[#111111]">
                      ${displayedBalanceUsd.toFixed(2)}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-[#6B7280]">
                      ≈ ฿{approxThbBalance.toLocaleString()} THB
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScreen("topup")}
                    className="inline-flex items-center gap-1 rounded-full bg-[#F4F4F4] px-3.5 py-2 text-xs font-semibold text-[#111111] transition hover:bg-[#EAEAEA]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add money
                  </button>
                </div>
              </div>

              {/* Recent Payments Card */}
              <div className="rounded-3xl bg-white p-5 shadow-[0_12px_36px_rgba(0,0,0,0.05)] ring-1 ring-black/5">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#6B7280]">Recent</p>
                  <span className="text-[11px] text-[#9CA3AF]">
                    {useSandboxRail ? "Sandbox" : "Demo"}
                  </span>
                </div>
                <div className="divide-y divide-[#F3F4F6]">
                  {recents.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FAF9F2] text-base">
                          {item.emoji}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-[#111111]">{item.merchant}</p>
                          <p className="text-[11px] text-[#6B7280]">{item.timeLabel}</p>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="text-sm font-semibold text-[#111111]">
                          -฿{item.amountThb.toFixed(0)}
                        </p>
                        <p className="text-[11px] text-[#9CA3AF]">${item.amountUsd.toFixed(2)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Sticky Bottom Scan CTA */}
            <div className="sticky bottom-4 pt-2">
              <button
                type="button"
                onClick={() => setScreen("scan")}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#FFDD00] py-4 text-base font-bold text-[#111111] shadow-[0_8px_24px_rgba(255,221,0,0.38)] transition hover:brightness-95 active:scale-[0.99]"
              >
                <QrCode className="h-5 w-5" />
                Scan PromptPay QR
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 3 — CAMERA SCAN */}
        {screen === "scan" && (
          <div className="flex flex-1 flex-col justify-between rounded-3xl bg-[#0B0F1A] p-5 text-white shadow-xl">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setScreen("home")}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-semibold">Scan PromptPay QR</span>
              <div className="w-9" />
            </div>

            <div className="my-5 flex flex-col items-center gap-4">
              <div className="relative flex h-[260px] w-[260px] items-center justify-center overflow-hidden rounded-3xl border-2 border-white/80 bg-black/40">
                <div id="bf-app-qr-reader" className="h-full w-full" />
                {!cameraActive && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-4">
                    <Camera className="h-8 w-8 text-white/60" />
                    <p className="text-xs text-white/75">
                      {cameraError || "Starting camera..."}
                    </p>
                  </div>
                )}
              </div>
              <p className="text-xs text-white/70">Point at any Thai PromptPay QR</p>
            </div>

            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-white/15 py-3 text-sm font-semibold text-white hover:bg-white/25"
              >
                <ImagePlus className="h-4 w-4" />
                Upload QR photo
              </button>

              {/* Quick sample QRs so anyone can test immediately without a physical QR */}
              <div className="pt-1">
                <p className="mb-2 text-center text-[11px] text-white/50">
                  Or try a sample Thai QR
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleQrDetected(fixtures[1].qr)}
                    className="rounded-2xl bg-white/10 px-3 py-2.5 text-left text-xs hover:bg-white/20"
                  >
                    <p className="font-semibold text-white">☕ Coffee Shop</p>
                    <p className="text-[11px] text-white/60">Enter any ฿</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQrDetected(fixtures[0].qr)}
                    className="rounded-2xl bg-white/10 px-3 py-2.5 text-left text-xs hover:bg-white/20"
                  >
                    <p className="font-semibold text-white">🍜 Noodle Shop</p>
                    <p className="text-[11px] text-white/60">฿245.50 preset</p>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 4 — QUICK AMOUNT */}
        {screen === "amount" && (
          <div className="flex flex-1 flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setScreen("scan")}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#111111] shadow-sm ring-1 ring-black/5"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="h-1 flex-1 mx-4 overflow-hidden rounded-full bg-[#E5E7EB]">
                  <div className="h-full w-1/2 rounded-full bg-[#2563EB]" />
                </div>
                <div className="w-9" />
              </div>

              <div className="rounded-3xl bg-white p-6 text-center shadow-[0_12px_36px_rgba(0,0,0,0.05)] ring-1 ring-black/5 space-y-5">
                <div>
                  <p className="text-xs text-[#6B7280]">Paying</p>
                  <p className="mt-0.5 text-base font-bold text-[#111111]">{merchantLabel}</p>
                </div>

                <div className="flex items-baseline justify-center gap-1">
                  <span className="text-3xl font-bold text-[#6B7280]">฿</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    value={amountText}
                    onChange={(e) => {
                      setAmountText(e.target.value);
                      const v = Number.parseFloat(e.target.value);
                      setAmountThb(Number.isFinite(v) ? v : 0);
                    }}
                    className="w-40 bg-transparent text-center text-5xl font-bold tracking-tight tabular-nums text-[#111111] focus:outline-none"
                  />
                </div>

                <p className="text-xs tabular-nums text-[#6B7280]">
                  ≈ ${(amountThb / 33.77).toFixed(2)} USD
                </p>

                {/* Buy Me a Coffee-style quick amount pills */}
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {QUICK_THB.map((preset) => {
                    const active = amountThb === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setAmountThb(preset);
                          setAmountText(String(preset));
                        }}
                        className={`rounded-full py-2 text-xs font-semibold tabular-nums transition ${
                          active
                            ? "bg-[#EFF6FF] text-[#2563EB] ring-2 ring-[#2563EB]"
                            : "bg-[#F4F4F4] text-[#111111] hover:bg-[#EAEAEA]"
                        }`}
                      >
                        ฿{preset}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-2 pb-2">
              <button
                type="button"
                disabled={amountThb <= 0}
                onClick={handleConfirmAmount}
                className="w-full rounded-full bg-[#FFDD00] py-4 text-base font-bold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.35)] transition hover:brightness-95 disabled:opacity-40"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 5 — ONE-CARD PAY */}
        {screen === "confirm" && (
          <div className="flex flex-1 flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setScreen(parsedQr?.amountThb ? "scan" : "amount")}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#111111] shadow-sm ring-1 ring-black/5"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="h-1 flex-1 mx-4 overflow-hidden rounded-full bg-[#E5E7EB]">
                  <div className="h-full w-5/6 rounded-full bg-[#2563EB]" />
                </div>
                <div className="w-9" />
              </div>

              <div className="rounded-3xl bg-white p-6 shadow-[0_12px_36px_rgba(0,0,0,0.05)] ring-1 ring-black/5 space-y-5">
                <div className="text-center">
                  <p className="text-xs text-[#6B7280]">Pay</p>
                  <p className="mt-0.5 text-base font-bold text-[#111111]">{merchantLabel}</p>
                  <p className="mt-3 text-5xl font-bold tracking-tight tabular-nums text-[#111111]">
                    ฿{amountThb.toFixed(2)}
                  </p>
                </div>

                <div className="border-t border-[#F3F4F6] pt-4 space-y-2.5 text-sm">
                  {loadingQuote ? (
                    <p className="text-center text-xs text-[#6B7280]">Getting best rate...</p>
                  ) : quote ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-[#6B7280]">You pay</span>
                        <span className="font-bold tabular-nums text-[#111111]">
                          ${Number.parseFloat(quote.cryptoAmountFormatted).toFixed(2)} USD
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#6B7280]">Rate</span>
                        <span className="tabular-nums text-[#4B5563]">
                          1 USD = ฿{quote.exchangeRateThbPerUsd}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowDetails((v) => !v)}
                        className="flex w-full items-center justify-center gap-1 pt-1 text-xs font-medium text-[#6B7280] hover:text-[#111111]"
                      >
                        Details
                        {showDetails ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>

                      {showDetails && (
                        <div className="rounded-2xl bg-[#FAF9F2] p-3 text-xs space-y-1.5 text-[#4B5563]">
                          <div className="flex justify-between">
                            <span>Service fee</span>
                            <span className="tabular-nums">${quote.providerFeeUsd.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Network fee</span>
                            <span className="tabular-nums text-[#10B981] font-medium">$0.00</span>
                          </div>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>

                {errorMsg && (
                  <p className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 break-words">
                    {errorMsg}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2.5 pb-2">
              <button
                type="button"
                disabled={paying || loadingQuote || !quote}
                onClick={handlePayNow}
                className="w-full rounded-full bg-[#FFDD00] py-4 text-base font-bold text-[#111111] shadow-[0_8px_24px_rgba(255,221,0,0.38)] transition hover:brightness-95 disabled:opacity-40"
              >
                {paying ? payStatusText : `Pay ฿${amountThb.toFixed(2)}`}
              </button>
              <p className="text-center text-xs text-[#6B7280]">
                Instant PromptPay · $0 network fee
              </p>
              <button
                type="button"
                onClick={() => setScreen("home")}
                className="w-full py-1.5 text-center text-xs font-medium text-[#6B7280] hover:text-[#111111]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 6 — PAID SLIP */}
        {screen === "paid" && paidReceipt && (
          <div className="flex flex-1 flex-col justify-between py-6">
            <div />
            <div className="rounded-3xl bg-white p-7 text-center shadow-[0_14px_40px_rgba(0,0,0,0.06)] ring-1 ring-black/5 space-y-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#10B981]/15 text-[#10B981]">
                <Check className="h-7 w-7 stroke-[2.75]" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#10B981]">Paid</p>
                <p className="text-4xl font-bold tracking-tight tabular-nums text-[#111111]">
                  ฿{paidReceipt.amountThb.toFixed(2)}
                </p>
                <p className="text-sm text-[#4B5563]">
                  to <span className="font-semibold text-[#111111]">{paidReceipt.merchant}</span>
                </p>
              </div>
              <div className="border-t border-[#F3F4F6] pt-4 text-xs text-[#6B7280] space-y-1">
                <p className="tabular-nums">
                  ${paidReceipt.amountUsd.toFixed(2)} USD · {paidReceipt.time}
                </p>
                <p className="font-mono text-[11px] text-[#9CA3AF]">
                  Ref {paidReceipt.ref} · {paidReceipt.modeLabel}
                </p>
              </div>
            </div>

            <div className="space-y-2.5 pt-6">
              <button
                type="button"
                onClick={() => setScreen("home")}
                className="w-full rounded-full bg-[#FFDD00] py-4 text-base font-bold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.35)] transition hover:brightness-95"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 7 — ADD MONEY */}
        {screen === "topup" && (
          <div className="flex flex-1 flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setScreen("home")}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#111111] shadow-sm ring-1 ring-black/5"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-bold text-[#111111]">Add money</span>
                <div className="w-9" />
              </div>

              <div className="rounded-3xl bg-white p-5 shadow-[0_12px_36px_rgba(0,0,0,0.05)] ring-1 ring-black/5 space-y-5">
                {/* Amount Pills */}
                <div className="grid grid-cols-3 gap-2">
                  {TOPUP_USD.map((amt) => {
                    const active = topUpAmount === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopUpAmount(amt)}
                        className={`rounded-full py-2.5 text-sm font-bold tabular-nums transition ${
                          active
                            ? "bg-[#EFF6FF] text-[#2563EB] ring-2 ring-[#2563EB]"
                            : "bg-[#F4F4F4] text-[#111111] hover:bg-[#EAEAEA]"
                        }`}
                      >
                        ${amt}
                      </button>
                    );
                  })}
                </div>

                {/* Copilot-style selectable rows */}
                <div className="space-y-2">
                  {(
                    [
                      ["CARD", "Apple Pay / Debit card", "Instant"],
                      ["BANK_TRANSFER", "US Bank (ACH)", "Lowest fee"],
                      ["DEPOSIT", "Deposit USDC", "Zero fee"],
                    ] as const
                  ).map(([val, title, sub]) => {
                    const selected = topUpMethod === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setTopUpMethod(val)}
                        className={`flex w-full items-center justify-between rounded-2xl px-4 py-3.5 text-left transition ${
                          selected
                            ? "bg-[#EFF6FF] ring-2 ring-[#2563EB]"
                            : "bg-white ring-1 ring-[#E5E7EB] hover:bg-[#FAF9F2]"
                        }`}
                      >
                        <span className="text-sm font-semibold text-[#111111]">{title}</span>
                        <span className="text-xs text-[#6B7280]">{sub}</span>
                      </button>
                    );
                  })}
                </div>

                {topUpMethod === "DEPOSIT" && devnetWallet ? (
                  <div className="rounded-2xl bg-[#FAF9F2] p-3.5 text-xs space-y-1.5">
                    <p className="text-[#6B7280]">Your receive address</p>
                    <p className="font-mono text-[11px] text-[#111111] break-all">
                      {devnetWallet.address}
                    </p>
                  </div>
                ) : (
                  <p className="text-center text-xs text-[#6B7280]">
                    {loadingTopUp
                      ? "Checking live rate..."
                      : topUpQuote?.usdcReceived
                        ? `You'll get ~$${topUpQuote.usdcReceived.toFixed(2)} USD · Ready right away`
                        : `You'll get ~$${topUpAmount.toFixed(2)} USD (demo preview)`}
                  </p>
                )}

                {topUpBanner && (
                  <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-700">
                    {topUpBanner}
                  </p>
                )}
              </div>
            </div>

            <div className="pb-2">
              <button
                type="button"
                onClick={handleDemoTopUp}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#FFDD00] py-4 text-base font-bold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.35)] transition hover:brightness-95"
              >
                {topUpMethod === "DEPOSIT" ? (
                  <>
                    <Copy className="h-4 w-4" />
                    {copiedAddr ? "Address copied" : "Copy address"}
                  </>
                ) : (
                  `Add $${topUpAmount}`
                )}
              </button>
            </div>
          </div>
        )}

        {/* QUIET SETTINGS / SANDBOX DRAWER */}
        {settingsOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-4 sm:items-center">
            <div className="w-full max-w-[400px] rounded-3xl bg-white p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#111111]">Settings</h2>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F4F4F4] text-[#4B5563]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-2xl bg-[#FAF9F2] p-3.5">
                  <div>
                    <p className="font-semibold text-[#111111]">Live Testnet Sandbox</p>
                    <p className="text-[11px] text-[#6B7280]">
                      {gaianAvailable
                        ? "Uses Gaian Sandbox + 0-SOL Candide Kora"
                        : "Demo mode only on this server"}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!gaianAvailable}
                    checked={useSandboxRail}
                    onChange={(e) => setUseSandboxRail(e.target.checked)}
                    className="h-4 w-4 accent-[#2563EB]"
                  />
                </div>

                {useSandboxRail && requiresAccessCode && (
                  <input
                    type="password"
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value)}
                    placeholder="Preview access code"
                    className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-xs text-[#111111] focus:border-[#2563EB] focus:outline-none"
                  />
                )}
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="w-full rounded-full bg-[#111111] py-3 text-xs font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
