"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Clock,
  Eye,
  EyeOff,
  Home,
  Plus,
  QrCode,
  TrendingUp,
  X,
} from "lucide-react";
import {
  AnimatedPaidCheck,
  FX_THB_PER_USD,
  INITIAL_TXS,
  MobileAppShell,
  getSampleQrs,
  useAnimatedNumber,
  type ConceptTx,
  type SampleQrOption,
} from "./shared";

type Tab = "home" | "rates" | "activity";
type Sheet =
  | null
  | { type: "scan" }
  | { type: "amount"; qr: SampleQrOption }
  | { type: "confirm"; qr: SampleQrOption; amountThb: number }
  | { type: "paid"; tx: ConceptTx }
  | { type: "add" };

const SPARK_SERIES: Record<"1D" | "1W" | "1M", number[]> = {
  "1D": [33.78, 33.81, 33.8, 33.84, 33.83, 33.86, 33.85],
  "1W": [33.61, 33.68, 33.72, 33.75, 33.79, 33.82, 33.85],
  "1M": [33.42, 33.55, 33.6, 33.58, 33.71, 33.79, 33.85],
};

export function ConceptA() {
  const samples = useMemo(() => getSampleQrs(), []);
  const [tab, setTab] = useState<Tab>("home");
  const [balanceUsd, setBalanceUsd] = useState(94.5);
  const animatedBal = useAnimatedNumber(balanceUsd);
  const [hideBal, setHideBal] = useState(false);
  const [txs, setTxs] = useState<ConceptTx[]>(INITIAL_TXS);
  const [sheet, setSheet] = useState<Sheet>(null);

  // Sheet controls
  const [customThb, setCustomThb] = useState("120");
  const [paying, setPaying] = useState(false);
  const [addUsd, setAddUsd] = useState(50);
  const [addMethod, setAddMethod] = useState<"card" | "ach">("card");
  const [range, setRange] = useState<"1D" | "1W" | "1M">("1W");
  const [calcUsd, setCalcUsd] = useState("100");

  function openQr(qr: SampleQrOption) {
    if (qr.parsed.amountThb && qr.parsed.amountThb > 0) {
      setSheet({ type: "confirm", qr, amountThb: qr.parsed.amountThb });
    } else {
      setCustomThb("120");
      setSheet({ type: "amount", qr });
    }
  }

  function handlePay(qr: SampleQrOption, amountThb: number) {
    setPaying(true);
    setTimeout(() => {
      const usdSpent = Number((amountThb / FX_THB_PER_USD).toFixed(2));
      const newTx: ConceptTx = {
        id: `tx-${Date.now()}`,
        merchant: qr.label,
        subtitle: "PromptPay QR",
        amountThb,
        amountUsd: usdSpent,
        time: "Just now",
        emoji: qr.emoji,
        ref: `BF-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        kind: "pay",
      };
      setBalanceUsd((b) => Math.max(0, Number((b - usdSpent).toFixed(2))));
      setTxs((prev) => [newTx, ...prev]);
      setPaying(false);
      setSheet({ type: "paid", tx: newTx });
    }, 950);
  }

  function handleAddFunds() {
    const feePct = addMethod === "card" ? 0.0244 : 0.005;
    const netUsd = Number((addUsd * (1 - feePct)).toFixed(2));
    const newTx: ConceptTx = {
      id: `tx-${Date.now()}`,
      merchant: addMethod === "card" ? "Added via Debit / Apple Pay" : "Added via US Bank (ACH)",
      subtitle: "Instant USD balance",
      amountThb: Number((netUsd * FX_THB_PER_USD).toFixed(2)),
      amountUsd: netUsd,
      time: "Just now",
      emoji: addMethod === "card" ? "💳" : "🏦",
      ref: `TOP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      kind: "topup",
    };
    setBalanceUsd((b) => Number((b + netUsd).toFixed(2)));
    setTxs((prev) => [newTx, ...prev]);
    setSheet(null);
  }

  return (
    <MobileAppShell activeConcept="a" darkBg>
      {/* TOP DARK HERO (ARQ / DolarApp composition) */}
      <div className="shrink-0 bg-[#111111] px-5 pt-4 pb-6 text-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFDD00] text-xs font-extrabold text-[#111111]">
              BF
            </div>
            <span className="text-xs font-semibold text-white/80">USD Account</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium tabular-nums text-[#FFDD00]">
              1 USD = ฿{FX_THB_PER_USD}
            </span>
            <button
              type="button"
              aria-label="Toggle balance visibility"
              onClick={() => setHideBal((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 active:scale-95"
            >
              {hideBal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Prominent Balance */}
        <div className="mt-5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-white/55">
            Available balance
          </p>
          <p className="mt-1 text-[42px] font-bold leading-none tracking-tight tabular-nums">
            {hideBal ? "$••••" : `$${animatedBal.toFixed(2)}`}
          </p>
          <p className="mt-1.5 text-xs tabular-nums text-white/60">
            {hideBal
              ? "≈ ฿•••• THB"
              : `≈ ฿${(animatedBal * FX_THB_PER_USD).toLocaleString(undefined, {
                  maximumFractionDigits: 0,
                })} THB`}
          </p>
        </div>

        {/* Inline Action Row */}
        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSheet({ type: "add" })}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-4 py-2.5 text-xs font-bold text-[#111111] transition active:scale-95"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            Add money
          </button>
          <button
            type="button"
            onClick={() => setTab("rates")}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20 active:scale-95"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Rates
          </button>
          <button
            type="button"
            aria-label="Scan QR"
            onClick={() => setSheet({ type: "scan" })}
            className="ml-auto flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-[#FFDD00] transition hover:bg-white/20 active:scale-95"
          >
            <QrCode className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* OVERLAPPING LIGHT SHEET SURFACE */}
      <div className="flex-1 overflow-y-auto rounded-t-[28px] bg-[#FAF9F2] px-5 pt-5 pb-24 text-[#111111]">
        {tab === "home" && (
          <div className="bf-fade-slide space-y-5">
            {/* Live Rate Strip */}
            <button
              type="button"
              onClick={() => setTab("rates")}
              className="flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-black/6 transition active:scale-[0.99]"
            >
              <div>
                <p className="text-xs font-bold text-[#111111]">USD → THB PromptPay</p>
                <p className="text-[11px] text-[#6B7280]">$0 network fee · Instant payout</p>
              </div>
              <div className="text-right tabular-nums">
                <p className="text-xs font-bold text-[#111111]">฿{FX_THB_PER_USD}</p>
                <p className="text-[11px] font-medium text-[#10B981]">Live rate</p>
              </div>
            </button>

            {/* Transactions */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                  Transactions
                </h2>
                <button
                  type="button"
                  onClick={() => setTab("activity")}
                  className="text-xs font-semibold text-[#111111]"
                >
                  See all
                </button>
              </div>
              <div className="divide-y divide-[#EFECE2] rounded-2xl bg-white px-4 ring-1 ring-black/6">
                {txs.slice(0, 4).map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => setSheet({ type: "paid", tx })}
                    className="flex w-full items-center justify-between py-3.5 text-left transition active:opacity-70"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FAF9F2] text-base">
                        {tx.emoji}
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#111111]">{tx.merchant}</p>
                        <p className="text-[11px] text-[#6B7280]">{tx.time}</p>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <p
                        className={`text-sm font-bold ${
                          tx.kind === "topup" ? "text-[#10B981]" : "text-[#111111]"
                        }`}
                      >
                        {tx.kind === "topup"
                          ? `+$${tx.amountUsd.toFixed(2)}`
                          : `-฿${tx.amountThb.toFixed(0)}`}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF]">
                        {tx.kind === "topup"
                          ? `≈ ฿${tx.amountThb.toFixed(0)}`
                          : `$${tx.amountUsd.toFixed(2)}`}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "rates" && (
          <div className="bf-fade-slide space-y-4">
            <div className="rounded-2xl bg-white p-4 ring-1 ring-black/6 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-[#6B7280]">Market Rate</p>
                  <p className="text-2xl font-bold tabular-nums">1 USD = ฿{FX_THB_PER_USD}</p>
                </div>
                <div className="flex gap-1 rounded-full bg-[#FAF9F2] p-1 text-[11px] font-semibold">
                  {(["1D", "1W", "1M"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`rounded-full px-2.5 py-1 transition ${
                        range === r ? "bg-[#FFDD00] text-[#111111]" : "text-[#6B7280]"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              {/* Minimal SVG sparkline */}
              <svg viewBox="0 0 280 64" className="h-16 w-full overflow-visible">
                <polyline
                  fill="none"
                  stroke="#111111"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={SPARK_SERIES[range]
                    .map((v, idx, arr) => {
                      const min = Math.min(...arr) - 0.05;
                      const max = Math.max(...arr) + 0.05;
                      const x = (idx / (arr.length - 1)) * 280;
                      const y = 56 - ((v - min) / (max - min)) * 48;
                      return `${x},${y}`;
                    })
                    .join(" ")}
                />
              </svg>
            </div>

            {/* Live Converter */}
            <div className="rounded-2xl bg-white p-4 ring-1 ring-black/6 space-y-3">
              <p className="text-xs font-bold text-[#6B7280]">Quick Estimate</p>
              <div className="flex items-center justify-between rounded-xl bg-[#FAF9F2] px-3.5 py-3">
                <span className="text-xs font-bold text-[#111111]">USD</span>
                <input
                  type="number"
                  inputMode="decimal"
                  value={calcUsd}
                  onChange={(e) => setCalcUsd(e.target.value)}
                  className="w-28 bg-transparent text-right text-lg font-bold tabular-nums focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#FAF9F2] px-3.5 py-3">
                <span className="text-xs font-bold text-[#111111]">THB PromptPay</span>
                <span className="text-lg font-bold tabular-nums text-[#111111]">
                  ฿{((Number.parseFloat(calcUsd) || 0) * FX_THB_PER_USD).toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        )}

        {tab === "activity" && (
          <div className="bf-fade-slide space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
              All Activity
            </h2>
            <div className="divide-y divide-[#EFECE2] rounded-2xl bg-white px-4 ring-1 ring-black/6">
              {txs.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => setSheet({ type: "paid", tx })}
                  className="flex w-full items-center justify-between py-3.5 text-left"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FAF9F2] text-base">
                      {tx.emoji}
                    </span>
                    <div>
                      <p className="text-sm font-semibold">{tx.merchant}</p>
                      <p className="text-[11px] text-[#6B7280]">
                        {tx.subtitle} · {tx.time}
                      </p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <p
                      className={`text-sm font-bold ${
                        tx.kind === "topup" ? "text-[#10B981]" : "text-[#111111]"
                      }`}
                    >
                      {tx.kind === "topup"
                        ? `+$${tx.amountUsd.toFixed(2)}`
                        : `-฿${tx.amountThb.toFixed(0)}`}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">Ref {tx.ref}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ANCHORED NATIVE BOTTOM TAB BAR */}
      <nav className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-around border-t border-black/8 bg-white/95 px-3 py-2.5 backdrop-blur">
        <button
          type="button"
          onClick={() => setTab("home")}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-semibold transition active:scale-95 ${
            tab === "home" ? "text-[#111111]" : "text-[#9CA3AF]"
          }`}
        >
          <Home className="h-4 w-4" />
          Home
        </button>

        <button
          type="button"
          onClick={() => setSheet({ type: "scan" })}
          className="flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-5 py-2.5 text-xs font-bold text-[#111111] shadow-[0_6px_18px_rgba(255,221,0,0.45)] transition active:scale-95"
        >
          <QrCode className="h-4 w-4" />
          Scan QR
        </button>

        <button
          type="button"
          onClick={() => setTab("rates")}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-semibold transition active:scale-95 ${
            tab === "rates" ? "text-[#111111]" : "text-[#9CA3AF]"
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          Rates
        </button>

        <button
          type="button"
          onClick={() => setTab("activity")}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-semibold transition active:scale-95 ${
            tab === "activity" ? "text-[#111111]" : "text-[#9CA3AF]"
          }`}
        >
          <Clock className="h-4 w-4" />
          Activity
        </button>
      </nav>

      {/* BOTTOM SHEETS (Scan / Amount / Morse-style Confirm / Receipt / Add Money) */}
      {sheet && (
        <div className="absolute inset-0 z-40 flex items-end bg-black/45 backdrop-blur-[2px]">
          <div className="bf-sheet-up w-full rounded-t-[28px] bg-white p-5 text-[#111111] shadow-2xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-black/15" />

            {sheet.type === "scan" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold">Scan PromptPay QR</h3>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF9F2]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Crisp Viewfinder */}
                <div className="relative flex h-48 items-center justify-center overflow-hidden rounded-2xl bg-[#111111]">
                  <div className="relative h-36 w-36 rounded-2xl border-2 border-[#FFDD00]/80">
                    <div className="bf-scan-beam absolute inset-x-2 h-0.5 rounded-full bg-[#FFDD00]" />
                  </div>
                  <p className="absolute bottom-2.5 text-[11px] text-white/70">
                    Tap a Thai merchant below to simulate scan
                  </p>
                </div>

                <div className="space-y-2">
                  {samples.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => openQr(s)}
                      className="flex w-full items-center justify-between rounded-2xl bg-[#FAF9F2] px-4 py-3 text-left transition active:scale-[0.98]"
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-lg">{s.emoji}</span>
                        <span className="text-sm font-semibold">{s.label}</span>
                      </div>
                      <span className="text-xs font-semibold text-[#6B7280]">{s.sub}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sheet.type === "amount" && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">Pay {sheet.qr.label}</span>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF9F2]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="text-center">
                  <div className="inline-flex items-baseline gap-1">
                    <span className="text-2xl font-bold text-[#6B7280]">฿</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={customThb}
                      onChange={(e) => setCustomThb(e.target.value)}
                      className="w-36 bg-transparent text-center text-5xl font-bold tabular-nums focus:outline-none"
                    />
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-[#6B7280]">
                    ≈ ${((Number.parseFloat(customThb) || 0) / FX_THB_PER_USD).toFixed(2)} USD
                  </p>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {[50, 100, 200, 500].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setCustomThb(String(v))}
                      className={`rounded-full py-2 text-xs font-bold tabular-nums transition active:scale-95 ${
                        Number(customThb) === v
                          ? "bg-[#111111] text-[#FFDD00]"
                          : "bg-[#FAF9F2] text-[#111111]"
                      }`}
                    >
                      ฿{v}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!Number(customThb) || Number(customThb) <= 0}
                  onClick={() =>
                    setSheet({
                      type: "confirm",
                      qr: sheet.qr,
                      amountThb: Number.parseFloat(customThb),
                    })
                  }
                  className="w-full rounded-full bg-[#FFDD00] py-3.5 text-sm font-bold text-[#111111] transition active:scale-[0.98] disabled:opacity-40"
                >
                  Review payment
                </button>
              </div>
            )}

            {sheet.type === "confirm" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF9F2] text-lg">
                      {sheet.qr.emoji}
                    </span>
                    <div>
                      <p className="text-xs text-[#6B7280]">Send PromptPay</p>
                      <p className="text-sm font-bold">{sheet.qr.label}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF9F2]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Morse-style tabular transparency rows */}
                <div className="divide-y divide-[#F3F4F6] rounded-2xl bg-[#FAF9F2] px-4 py-1 text-xs">
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">From</span>
                    <span className="font-semibold">USD Balance</span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Average speed</span>
                    <span className="font-semibold">Instant (~3s)</span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Network fee</span>
                    <span className="font-semibold text-[#10B981]">$0.00 (Sponsored)</span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Exchange rate</span>
                    <span className="tabular-nums font-semibold">1 USD = ฿{FX_THB_PER_USD}</span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Total withdrawn</span>
                    <span className="tabular-nums font-bold">
                      ${(sheet.amountThb / FX_THB_PER_USD).toFixed(2)} USD
                    </span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Merchant gets</span>
                    <span className="tabular-nums font-bold text-sm">
                      ฿{sheet.amountThb.toFixed(2)} THB
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={paying}
                  onClick={() => handlePay(sheet.qr, sheet.amountThb)}
                  className="w-full rounded-full bg-[#FFDD00] py-4 text-sm font-bold text-[#111111] shadow-[0_6px_20px_rgba(255,221,0,0.4)] transition active:scale-[0.98]"
                >
                  {paying ? "Sending payment..." : `Pay ฿${sheet.amountThb.toFixed(2)}`}
                </button>
              </div>
            )}

            {sheet.type === "paid" && (
              <div className="space-y-4 py-2 text-center">
                <AnimatedPaidCheck />
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#10B981]">
                    {sheet.tx.kind === "topup" ? "Added" : "Paid"}
                  </p>
                  <p className="mt-1 text-3xl font-bold tabular-nums">
                    {sheet.tx.kind === "topup"
                      ? `+$${sheet.tx.amountUsd.toFixed(2)}`
                      : `฿${sheet.tx.amountThb.toFixed(2)}`}
                  </p>
                  <p className="mt-1 text-xs text-[#6B7280]">
                    {sheet.tx.merchant} · Ref {sheet.tx.ref}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="w-full rounded-full bg-[#111111] py-3.5 text-sm font-bold text-white transition active:scale-[0.98]"
                >
                  Done
                </button>
              </div>
            )}

            {sheet.type === "add" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold">Add USD</h3>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF9F2]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[20, 50, 100].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAddUsd(amt)}
                      className={`rounded-full py-2.5 text-sm font-bold tabular-nums transition active:scale-95 ${
                        addUsd === amt ? "bg-[#111111] text-[#FFDD00]" : "bg-[#FAF9F2]"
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
                      className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left ring-1 transition ${
                        addMethod === id
                          ? "bg-[#FAF9F2] ring-2 ring-[#111111]"
                          : "bg-white ring-black/10"
                      }`}
                    >
                      <span className="font-semibold">{title}</span>
                      <span className="text-[#6B7280]">{sub}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleAddFunds}
                  className="w-full rounded-full bg-[#FFDD00] py-3.5 text-sm font-bold text-[#111111] transition active:scale-[0.98]"
                >
                  Add ${addUsd}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </MobileAppShell>
  );
}
