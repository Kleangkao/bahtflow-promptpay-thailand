"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Wallet,
  XCircle,
} from "lucide-react";
import type {
  NormalizedOnRampQuote,
  OnRampChain,
  OnRampCheckoutSession,
  OnRampCountry,
  OnRampFiatCurrency,
  OnRampPaymentMethod,
} from "@/lib/onramp/types";

const USD_PRESETS = [20, 50, 100];
const THB_PRESETS = [700, 1700, 3400];

export function TopUpPlayground() {
  const [fiatCurrency, setFiatCurrency] = useState<OnRampFiatCurrency>("USD");
  const [fiatAmount, setFiatAmount] = useState<number>(50);
  const [chain, setChain] = useState<OnRampChain>("solana");
  const [paymentMethod, setPaymentMethod] = useState<OnRampPaymentMethod>("CARD");
  const [country, setCountry] = useState<OnRampCountry>("US");
  const [destinationAddress, setDestinationAddress] = useState<string>("");

  const [quotes, setQuotes] = useState<NormalizedOnRampQuote[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkoutSession, setCheckoutSession] = useState<OnRampCheckoutSession | null>(null);
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  // Pre-fill non-custodial Solana address from local Devnet test wallet if present
  useEffect(() => {
    if (chain === "solana") {
      try {
        const saved = window.localStorage.getItem("bahtflow_devnet_wallet_v1");
        if (saved) {
          const parsed = JSON.parse(saved) as { address?: string };
          if (parsed.address) {
            setDestinationAddress(parsed.address);
            return;
          }
        }
      } catch {
        // ignore
      }
      setDestinationAddress("45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF");
    } else {
      setDestinationAddress("0x49Df1177F036d3FB39B8Fd5bA95efeFCA5f86799");
    }
  }, [chain]);

  const fetchQuotes = useCallback(async () => {
    setLoading(true);
    setError(null);
    setCheckoutSession(null);
    try {
      const res = await fetch("/api/onramp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quotes",
          fiatCurrency,
          fiatAmount,
          chain,
          paymentMethod,
          country,
        }),
      });
      const data = (await res.json()) as {
        quotes?: NormalizedOnRampQuote[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Failed to fetch on-ramp quotes.");
      } else {
        setQuotes(data.quotes ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [fiatCurrency, fiatAmount, chain, paymentMethod, country]);

  useEffect(() => {
    fetchQuotes();
  }, [fetchQuotes]);

  async function handleLaunchSandbox(providerId: string) {
    setLaunchingId(providerId);
    setError(null);
    setCheckoutSession(null);
    try {
      const res = await fetch("/api/onramp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "checkout",
          providerId,
          fiatCurrency,
          fiatAmount,
          chain,
          paymentMethod,
          country,
          destinationAddress,
        }),
      });
      const data = (await res.json()) as {
        session?: OnRampCheckoutSession;
        error?: string;
      };
      if (!res.ok || !data.session) {
        setError(data.error || "Could not prepare sandbox checkout session.");
      } else {
        setCheckoutSession(data.session);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sandbox checkout error");
    } finally {
      setLaunchingId(null);
    }
  }

  const presets = fiatCurrency === "USD" ? USD_PRESETS : THB_PRESETS;

  return (
    <div className="space-y-5">
      {/* Safety & Regulatory Reality Banner */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-950/35 p-3.5 text-xs text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div className="space-y-1">
          <p className="font-semibold text-amber-100">
            Isolated Card Top-Up Lab (Read-Only Quotes &amp; Sandbox Checkout — No Real Purchases)
          </p>
          <p>
            Compares live provider-agnostic <code className="text-amber-100">OnRampAdapter</code>{" "}
            quotes for topping up a non-custodial USDC wallet before scanning Thai PromptPay QRs. A
            successful quote does <strong>not</strong> guarantee card-issuer approval (credit cards
            may add 1–3% FX fees or treat crypto MCC 6051 as a cash advance), and using licensed
            on-ramps does <strong>not</strong> automatically resolve BahtFlow&apos;s local regulatory
            obligations.
          </p>
        </div>
      </div>

      {/* Controls Card */}
      <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Currency & Presets */}
          <div className="space-y-1.5 text-xs">
            <span className="text-slate-400 font-medium">Fiat Currency &amp; Amount</span>
            <div className="flex gap-1.5">
              {(["USD", "THB"] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => {
                    setFiatCurrency(cur);
                    setFiatAmount(cur === "USD" ? 50 : 1700);
                    if (cur === "THB") setCountry("TH");
                  }}
                  className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                    fiatCurrency === cur
                      ? "bg-teal-500 text-slate-950"
                      : "border border-slate-700 bg-slate-950 text-slate-300"
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              {presets.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setFiatAmount(amt)}
                  className={`flex-1 rounded-lg py-1 text-[11px] font-medium transition ${
                    fiatAmount === amt
                      ? "border border-teal-400 bg-teal-950/60 text-teal-200"
                      : "border border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  {fiatCurrency === "USD" ? `$${amt}` : `฿${amt.toLocaleString()}`}
                </button>
              ))}
            </div>
          </div>

          {/* Payment Method */}
          <div className="space-y-1.5 text-xs">
            <span className="text-slate-400 font-medium">Payment Method</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["CARD", "Debit / Credit"],
                  ["APPLE_PAY", "Apple Pay"],
                  ["GOOGLE_PAY", "Google Pay"],
                  ["BANK_TRANSFER", "Bank / ACH"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPaymentMethod(val)}
                  className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                    paymentMethod === val
                      ? "bg-indigo-500 text-white font-semibold"
                      : "border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Destination Chain */}
          <div className="space-y-1.5 text-xs">
            <span className="text-slate-400 font-medium">Destination Chain (USDC)</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["solana", "Solana USDC"],
                  ["base", "Base USDC"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setChain(val)}
                  className={`rounded-lg px-2 py-2 text-[11px] font-medium transition ${
                    chain === val
                      ? "bg-teal-500 text-slate-950 font-semibold"
                      : "border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Country */}
          <div className="space-y-1.5 text-xs">
            <span className="text-slate-400 font-medium">User Country</span>
            <div className="grid grid-cols-4 gap-1.5">
              {(["US", "GB", "SG", "TH"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCountry(c)}
                  className={`rounded-lg py-2 text-[11px] font-semibold transition ${
                    country === c
                      ? "bg-amber-400 text-slate-950"
                      : "border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Non-Custodial Wallet Destination */}
        <div className="flex flex-col gap-2 border-t border-slate-800 pt-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5 text-xs text-slate-300 shrink-0">
            <Wallet className="h-3.5 w-3.5 text-teal-400" />
            <span>Non-Custodial Destination ({chain === "solana" ? "Solana" : "Base"}):</span>
          </div>
          <input
            type="text"
            value={destinationAddress}
            onChange={(e) => setDestinationAddress(e.target.value)}
            placeholder={chain === "solana" ? "Solana address..." : "0x... Base address"}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={loading}
            onClick={fetchQuotes}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Quotes
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200 break-words">
          {error}
        </p>
      )}

      {/* Sandbox Checkout Session Preview */}
      {checkoutSession && (
        <div className="rounded-2xl border border-indigo-500/40 bg-indigo-950/35 p-4 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-indigo-100">
              {checkoutSession.displayName} —{" "}
              {checkoutSession.mode === "SANDBOX_DEMO"
                ? "Official Sandbox Checkout Ready"
                : "Hosted Preview Link Ready (Do Not Buy)"}
            </span>
            <span className="rounded-full border border-indigo-400/40 bg-indigo-950 px-2 py-0.5 font-mono text-[10px] text-indigo-200">
              Direct to {checkoutSession.chain.toUpperCase()} wallet
            </span>
          </div>
          <p className="text-amber-200">{checkoutSession.warning}</p>
          <p className="font-mono text-[11px] text-slate-300 break-all">
            Destination: {checkoutSession.destinationAddress}
          </p>
          <a
            href={checkoutSession.checkoutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open {checkoutSession.displayName}{" "}
            {checkoutSession.mode === "SANDBOX_DEMO" ? "Sandbox" : "Preview"}
          </a>
        </div>
      )}

      {/* Side-by-Side Provider Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {quotes.map((q) => (
          <div
            key={q.providerId}
            className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">{q.displayName}</h3>
                  <span className="text-[10px] text-slate-400">
                    {q.quoteSource === "LIVE_API_QUOTE"
                      ? "Live API Quote"
                      : "Live Asset Config Estimate"}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    q.thailandSupported
                      ? "border border-emerald-500/40 bg-emerald-950/60 text-emerald-300"
                      : "border border-slate-700 bg-slate-950 text-slate-400"
                  }`}
                >
                  {q.thailandSupported ? "TH Supported" : "Travelers Only"}
                </span>
              </div>

              {q.available ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-slate-400">Est. USDC Received</span>
                    <span className="text-base font-bold text-teal-300 font-mono">
                      {q.usdcReceived?.toFixed(2)} USDC
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-300">
                    <span className="text-slate-400">Provider Fee</span>
                    <span className="font-mono">
                      {q.fiatCurrency} {q.providerFeeFiat?.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-300">
                    <span className="text-slate-400">Network Fee</span>
                    <span className="font-mono">
                      {q.fiatCurrency} {q.networkFeeFiat?.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-800 pt-1.5 text-[11px]">
                    <span className="text-slate-400">Effective On-Ramp Cost</span>
                    <span className="font-mono font-semibold text-amber-300">
                      {q.effectiveFeePercent?.toFixed(2)}%
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-slate-400">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  <span>{q.unavailableReason || "Unavailable for this combination."}</span>
                </div>
              )}

              <div className="space-y-1 text-[11px] text-slate-400">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                  <span>Direct to non-custodial wallet</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CreditCard className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                  <span>Min: {q.minPurchaseLabel} · MoR: {q.chargebackMoR}</span>
                </div>
              </div>

              {q.caveats.length > 0 && (
                <ul className="space-y-1 border-t border-slate-800/80 pt-2 text-[10px] text-slate-400 list-disc pl-4">
                  {q.caveats.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              )}
            </div>

            <button
              type="button"
              disabled={!q.sandboxCheckoutSupported || !q.available || launchingId === q.providerId}
              onClick={() => handleLaunchSandbox(q.providerId)}
              className="w-full rounded-xl border border-indigo-500/40 bg-indigo-950/50 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-900/50 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              {launchingId === q.providerId
                ? "Preparing Sandbox Link..."
                : q.providerId === "coinbase-onramp"
                  ? "Mint Session Token & Preview"
                  : "Launch Sandbox Checkout"}
            </button>
          </div>
        ))}
      </div>

      {/* Explicit Issuer-Fee & Regulatory Caveat Card */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5 text-[11px] text-slate-400">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <p>
          <strong className="text-slate-200">Issuer Fees &amp; Compliance Note:</strong> Bank/card
          issuers may charge an additional 0%–3% foreign FX fee or classify crypto purchases (MCC
          6051) as a cash advance (3%–5% + immediate APR) on credit cards — debit cards and bank/ACH
          top-ups avoid cash-advance charges. Even when a licensed on-ramp acts as Merchant of
          Record for card chargebacks, BahtFlow must independently confirm Thai Bank of Thailand
          (BOT) / local regulatory compliance before enabling production flows.
        </p>
      </div>
    </div>
  );
}
