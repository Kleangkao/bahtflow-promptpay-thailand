"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  Clock,
  Delete,
  Plus,
  QrCode,
  Wallet,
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

type DockTab = "pay" | "wallet" | "activity";
type FlowStep =
  | { name: "dock" }
  | { name: "pick_qr" }
  | { name: "confirm"; qr: SampleQrOption; amountThb: number }
  | { name: "receipt"; tx: ConceptTx }
  | { name: "topup" };

export function ConceptB() {
  const samples = useMemo(() => getSampleQrs(), []);
  const [dock, setDock] = useState<DockTab>("pay");
  const [step, setStep] = useState<FlowStep>({ name: "dock" });

  const [balanceUsd, setBalanceUsd] = useState(94.5);
  const animatedBal = useAnimatedNumber(balanceUsd);
  const [txs, setTxs] = useState<ConceptTx[]>(INITIAL_TXS);

  // Cash App numpad state
  const [currency, setCurrency] = useState<"THB" | "USD">("THB");
  const [numStr, setNumStr] = useState("120");
  const [paying, setPaying] = useState(false);

  const numericInput = Number.parseFloat(numStr) || 0;
  const effectiveThb =
    currency === "THB" ? numericInput : Number((numericInput * FX_THB_PER_USD).toFixed(2));
  const effectiveUsd =
    currency === "USD" ? numericInput : Number((numericInput / FX_THB_PER_USD).toFixed(2));

  function pressKey(k: string) {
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

  function toggleCurrency() {
    if (currency === "THB") {
      setCurrency("USD");
      setNumStr(effectiveUsd > 0 ? effectiveUsd.toFixed(2) : "0");
    } else {
      setCurrency("THB");
      setNumStr(effectiveThb > 0 ? String(Math.round(effectiveThb)) : "0");
    }
  }

  function chooseMerchant(qr: SampleQrOption) {
    const thb =
      qr.parsed.amountThb && qr.parsed.amountThb > 0
        ? qr.parsed.amountThb
        : Math.max(20, effectiveThb);
    setStep({ name: "confirm", qr, amountThb: thb });
  }

  function executePay(qr: SampleQrOption, amountThb: number) {
    setPaying(true);
    setTimeout(() => {
      const usdSpent = Number((amountThb / FX_THB_PER_USD).toFixed(2));
      const tx: ConceptTx = {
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
      setTxs((prev) => [tx, ...prev]);
      setPaying(false);
      setStep({ name: "receipt", tx });
    }, 900);
  }

  function quickTopUp(amt: number) {
    const netUsd = Number((amt * (1 - 0.0244)).toFixed(2));
    setBalanceUsd((b) => Number((b + netUsd).toFixed(2)));
    setTxs((prev) => [
      {
        id: `tx-${Date.now()}`,
        merchant: "Added via Apple Pay",
        subtitle: "Instant top-up",
        amountThb: Number((netUsd * FX_THB_PER_USD).toFixed(2)),
        amountUsd: netUsd,
        time: "Just now",
        emoji: "💳",
        ref: `TOP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        kind: "topup",
      },
      ...prev,
    ]);
    setStep({ name: "dock" });
    setDock("wallet");
  }

  return (
    <MobileAppShell activeConcept="b">
      {step.name === "dock" && (
        <>
          {/* Top Utility Bar (Cash App ergonomics) */}
          <div className="flex shrink-0 items-center justify-between px-5 pt-4 pb-2">
            <button
              type="button"
              aria-label="Scan QR"
              onClick={() => setStep({ name: "pick_qr" })}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#111111] ring-1 ring-black/10 transition active:scale-90"
            >
              <QrCode className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setDock("wallet")}
              className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold tabular-nums text-[#111111] ring-1 ring-black/10 transition active:scale-95"
            >
              ${animatedBal.toFixed(2)}
            </button>

            <button
              type="button"
              aria-label="Activity"
              onClick={() => setDock("activity")}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#111111] ring-1 ring-black/10 transition active:scale-90"
            >
              <Clock className="h-4 w-4" />
            </button>
          </div>

          {/* TAB 1: NUMPAD-FIRST PAY */}
          {dock === "pay" && (
            <div className="bf-fade-slide flex flex-1 flex-col justify-between px-5 pb-24">
              {/* Giant Expressive Amount + Peanut Currency Swap */}
              <div className="flex flex-1 flex-col items-center justify-center">
                <p className="text-[54px] font-extrabold leading-none tracking-tight tabular-nums text-[#111111] transition-transform">
                  {currency === "THB" ? "฿" : "$"}
                  {numStr}
                </p>
                <button
                  type="button"
                  onClick={toggleCurrency}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold tabular-nums text-[#111111] ring-1 ring-black/10 transition active:scale-95"
                >
                  <span>
                    ≈ {currency === "THB" ? `$${effectiveUsd.toFixed(2)} USD` : `฿${effectiveThb.toFixed(0)} THB`}
                  </span>
                  <ArrowUpDown className="h-3 w-3 text-[#6B7280]" />
                </button>
              </div>

              {/* Borderless 3x4 Cash App Numpad */}
              <div className="grid grid-cols-3 gap-y-1.5 pb-4 text-center">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => pressKey(k)}
                    className="flex h-12 items-center justify-center rounded-2xl text-2xl font-bold tabular-nums text-[#111111] transition active:scale-90 active:bg-black/5"
                  >
                    {k === "del" ? <Delete className="h-5 w-5" /> : k}
                  </button>
                ))}
              </div>

              {/* Dual Thumb-Zone Pills (Peanut-inspired crisp border + offset shadow) */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep({ name: "topup" })}
                  className="rounded-full border-[1.5px] border-[#111111] bg-white py-3.5 text-sm font-bold text-[#111111] shadow-[0_3px_0_#111111] transition active:translate-y-[2px] active:shadow-none"
                >
                  Add money
                </button>
                <button
                  type="button"
                  disabled={effectiveThb <= 0}
                  onClick={() => setStep({ name: "pick_qr" })}
                  className="rounded-full border-[1.5px] border-[#111111] bg-[#FFDD00] py-3.5 text-sm font-bold text-[#111111] shadow-[0_3px_0_#111111] transition active:translate-y-[2px] active:shadow-none disabled:opacity-40"
                >
                  Scan &amp; Pay
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: WALLET (Peanut / Cash App Balance) */}
          {dock === "wallet" && (
            <div className="bf-fade-slide flex-1 overflow-y-auto px-5 pt-3 pb-24 space-y-4">
              <div className="rounded-3xl border-[1.5px] border-[#111111] bg-white p-5 shadow-[0_4px_0_#111111] space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                    Cash Balance
                  </span>
                  <span className="rounded-full bg-[#FFDD00] px-2.5 py-0.5 text-[11px] font-bold">
                    $0 Gas
                  </span>
                </div>
                <div>
                  <p className="text-4xl font-extrabold tracking-tight tabular-nums">
                    ${animatedBal.toFixed(2)}
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-[#6B7280]">
                    ≈ ฿{(animatedBal * FX_THB_PER_USD).toFixed(0)} THB ready to spend
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setStep({ name: "topup" })}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border-[1.5px] border-[#111111] bg-[#FFDD00] py-2.5 text-xs font-bold shadow-[0_2px_0_#111111] active:translate-y-[1px] active:shadow-none"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add money
                  </button>
                  <button
                    type="button"
                    onClick={() => setDock("pay")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border-[1.5px] border-[#111111] bg-[#FAF9F2] py-2.5 text-xs font-bold"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Pay QR
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">Recent</p>
                {txs.slice(0, 3).map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => setStep({ name: "receipt", tx })}
                    className="flex w-full items-center justify-between rounded-2xl border-[1.5px] border-[#111111] bg-white px-4 py-3 text-left transition active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-lg">{tx.emoji}</span>
                      <div>
                        <p className="text-sm font-bold">{tx.merchant}</p>
                        <p className="text-[11px] text-[#6B7280]">{tx.time}</p>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold tabular-nums">
                      {tx.kind === "topup"
                        ? `+$${tx.amountUsd.toFixed(2)}`
                        : `-฿${tx.amountThb.toFixed(0)}`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: ACTIVITY */}
          {dock === "activity" && (
            <div className="bf-fade-slide flex-1 overflow-y-auto px-5 pt-3 pb-24 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">Activity</p>
              {txs.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => setStep({ name: "receipt", tx })}
                  className="flex w-full items-center justify-between rounded-2xl border-[1.5px] border-[#111111] bg-white px-4 py-3 text-left"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-lg">{tx.emoji}</span>
                    <div>
                      <p className="text-sm font-bold">{tx.merchant}</p>
                      <p className="text-[11px] text-[#6B7280]">
                        {tx.subtitle} · {tx.time}
                      </p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-sm font-extrabold">
                      {tx.kind === "topup"
                        ? `+$${tx.amountUsd.toFixed(2)}`
                        : `-฿${tx.amountThb.toFixed(0)}`}
                    </p>
                    <p className="text-[11px] text-[#6B7280]">${tx.amountUsd.toFixed(2)}</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* CASH APP FLOATING PILL DOCK */}
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center">
            <div className="pointer-events-auto flex items-center gap-1 rounded-full border-[1.5px] border-[#111111] bg-white px-2 py-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.12)]">
              <button
                type="button"
                onClick={() => setDock("wallet")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold tabular-nums transition ${
                  dock === "wallet" ? "bg-[#FFDD00] text-[#111111]" : "text-[#6B7280]"
                }`}
              >
                <Wallet className="h-3.5 w-3.5" />${animatedBal.toFixed(0)}
              </button>
              <button
                type="button"
                onClick={() => setDock("pay")}
                className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition ${
                  dock === "pay" ? "bg-[#111111] text-[#FFDD00]" : "text-[#6B7280]"
                }`}
              >
                ฿ Pay
              </button>
              <button
                type="button"
                onClick={() => setDock("activity")}
                className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  dock === "activity" ? "bg-[#FFDD00] text-[#111111]" : "text-[#6B7280]"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* PICK QR / SIMULATED SCAN */}
      {step.name === "pick_qr" && (
        <div className="bf-fade-slide flex flex-1 flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep({ name: "dock" })}
              className="flex h-10 w-10 items-center justify-center rounded-full border-[1.5px] border-[#111111] bg-white"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-extrabold">Scan to Pay</span>
            <div className="w-10" />
          </div>

          <div className="relative my-4 flex h-52 items-center justify-center overflow-hidden rounded-3xl border-[1.5px] border-[#111111] bg-[#111111]">
            <div className="relative h-36 w-36 rounded-2xl border-2 border-[#FFDD00]">
              <div className="bf-scan-beam absolute inset-x-2 h-0.5 rounded-full bg-[#FFDD00]" />
            </div>
            <span className="absolute bottom-3 text-[11px] font-medium text-white/75">
              Tap a Thai PromptPay QR below
            </span>
          </div>

          <div className="space-y-2.5">
            {samples.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => chooseMerchant(s)}
                className="flex w-full items-center justify-between rounded-2xl border-[1.5px] border-[#111111] bg-white px-4 py-3.5 text-left shadow-[0_3px_0_#111111] transition active:translate-y-[2px] active:shadow-none"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl">{s.emoji}</span>
                  <div>
                    <p className="text-sm font-bold">{s.label}</p>
                    <p className="text-[11px] text-[#6B7280]">
                      {s.parsed.amountThb ? `Preset ฿${s.parsed.amountThb}` : `Pay ฿${effectiveThb}`}
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-[#FFDD00] px-2.5 py-1 text-xs font-bold">
                  Select
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* PEANUT-STYLE STRUCTURED CONFIRMATION */}
      {step.name === "confirm" && (
        <div className="bf-fade-slide flex flex-1 flex-col justify-between p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep({ name: "pick_qr" })}
                className="flex h-10 w-10 items-center justify-center rounded-full border-[1.5px] border-[#111111] bg-white"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-extrabold">Pay</span>
              <div className="w-10" />
            </div>

            <div className="rounded-2xl border-[1.5px] border-[#111111] bg-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                Paying
              </p>
              <p className="mt-0.5 text-base font-extrabold">
                {step.qr.emoji} {step.qr.label}
              </p>
            </div>

            <div className="rounded-2xl border-[1.5px] border-[#111111] bg-white p-5 text-center">
              <p className="text-4xl font-extrabold tabular-nums">
                ฿{step.amountThb.toFixed(2)}
              </p>
              <p className="mt-1 text-xs font-bold tabular-nums text-[#6B7280]">
                ≈ ${(step.amountThb / FX_THB_PER_USD).toFixed(2)} USD
              </p>
            </div>

            <div className="rounded-2xl border-[1.5px] border-[#111111] bg-white p-4 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Exchange rate</span>
                <span className="font-bold tabular-nums">1 USD = ฿{FX_THB_PER_USD}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Network fee</span>
                <span className="rounded-full bg-[#10B981]/15 px-2 py-0.5 font-bold text-[#10B981]">
                  Sponsored · $0.00
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={paying}
            onClick={() => executePay(step.qr, step.amountThb)}
            className="w-full rounded-full border-[1.5px] border-[#111111] bg-[#FFDD00] py-4 text-base font-extrabold text-[#111111] shadow-[0_4px_0_#111111] transition active:translate-y-[2px] active:shadow-none"
          >
            {paying ? "Sending..." : `Pay ฿${step.amountThb.toFixed(2)}`}
          </button>
        </div>
      )}

      {/* LIRONA-STYLE PHYSICAL RECEIPT SLIP */}
      {step.name === "receipt" && (
        <div className="bf-fade-slide flex flex-1 flex-col justify-between p-5">
          <div />
          <div className="rounded-3xl border-[1.5px] border-[#111111] bg-white p-6 text-center shadow-[0_6px_0_#111111] space-y-4">
            <AnimatedPaidCheck />
            <div>
              <span className="inline-block rounded-full border border-[#111111] bg-[#FFDD00] px-3 py-0.5 font-mono text-[11px] font-bold">
                NO GAS FEES · -$0.00
              </span>
              <p className="mt-3 text-4xl font-extrabold tabular-nums">
                {step.tx.kind === "topup"
                  ? `+$${step.tx.amountUsd.toFixed(2)}`
                  : `฿${step.tx.amountThb.toFixed(2)}`}
              </p>
              <p className="mt-1 text-sm font-bold">{step.tx.merchant}</p>
            </div>
            <div className="border-t border-dashed border-black/20 pt-3 font-mono text-[11px] text-[#6B7280] space-y-1">
              <div className="flex justify-between">
                <span>USD EQUIVALENT</span>
                <span>${step.tx.amountUsd.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>RECEIPT REF</span>
                <span>{step.tx.ref}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setStep({ name: "dock" });
              setDock("pay");
            }}
            className="w-full rounded-full border-[1.5px] border-[#111111] bg-[#111111] py-4 text-sm font-extrabold text-[#FFDD00]"
          >
            Done
          </button>
        </div>
      )}

      {/* QUICK TOP-UP */}
      {step.name === "topup" && (
        <div className="bf-fade-slide flex flex-1 flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep({ name: "dock" })}
              className="flex h-10 w-10 items-center justify-center rounded-full border-[1.5px] border-[#111111] bg-white"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-extrabold">Add money</span>
            <div className="w-10" />
          </div>

          <div className="space-y-3">
            {[20, 50, 100].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => quickTopUp(amt)}
                className="flex w-full items-center justify-between rounded-2xl border-[1.5px] border-[#111111] bg-white px-5 py-4 text-left shadow-[0_3px_0_#111111] transition active:translate-y-[2px] active:shadow-none"
              >
                <div>
                  <p className="text-lg font-extrabold tabular-nums">Add ${amt}</p>
                  <p className="text-xs text-[#6B7280]">Apple Pay / Debit · 2.44% fee</p>
                </div>
                <span className="rounded-full bg-[#FFDD00] px-3 py-1 text-xs font-bold tabular-nums">
                  +${(amt * 0.9756).toFixed(2)}
                </span>
              </button>
            ))}
          </div>
          <div />
        </div>
      )}
    </MobileAppShell>
  );
}
