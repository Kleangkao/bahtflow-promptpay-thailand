"use client";

import { useMemo, useState } from "react";
import {
  Clock,
  Delete,
  Flashlight,
  ImagePlus,
  Plus,
  QrCode,
  Wallet,
  X,
} from "lucide-react";
import {
  AnimatedPaidCheck,
  FX_THB_PER_USD,
  INITIAL_TXS,
  MobileAppShell,
  SlideToPayButton,
  getSampleQrs,
  useAnimatedNumber,
  type ConceptTx,
  type SampleQrOption,
} from "./shared";

type ScanMode = "scan" | "mycode";
type OverlaySheet =
  | null
  | { type: "amount"; qr: SampleQrOption }
  | { type: "confirm"; qr: SampleQrOption; amountThb: number }
  | { type: "paid"; tx: ConceptTx }
  | { type: "wallet" }
  | { type: "history" };

export function ConceptC() {
  const samples = useMemo(() => getSampleQrs(), []);
  const [scanMode, setScanMode] = useState<ScanMode>("scan");
  const [flashOn, setFlashOn] = useState(false);

  const [balanceUsd, setBalanceUsd] = useState(94.5);
  const animatedBal = useAnimatedNumber(balanceUsd);
  const [txs, setTxs] = useState<ConceptTx[]>(INITIAL_TXS);
  const [sheet, setSheet] = useState<OverlaySheet>(null);

  // Static QR numpad state
  const [amountStr, setAmountStr] = useState("100");
  const [paying, setPaying] = useState(false);

  function handleSelectQr(qr: SampleQrOption) {
    if (qr.parsed.amountThb && qr.parsed.amountThb > 0) {
      setSheet({ type: "confirm", qr, amountThb: qr.parsed.amountThb });
    } else {
      setAmountStr("100");
      setSheet({ type: "amount", qr });
    }
  }

  function pressDigit(k: string) {
    if (k === "del") {
      setAmountStr((s) => (s.length <= 1 ? "0" : s.slice(0, -1)));
      return;
    }
    setAmountStr((s) => (s === "0" ? k : s.length >= 5 ? s : s + k));
  }

  function completeSlidePay(qr: SampleQrOption, amountThb: number) {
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
    }, 850);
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
    setSheet(null);
  }

  return (
    <MobileAppShell activeConcept="c" darkBg>
      {/* TOP BAR OVER SCANNER (Moreta Pay ergonomics) */}
      <div className="z-10 flex shrink-0 items-center justify-between px-4 pt-4 pb-2">
        <button
          type="button"
          onClick={() => setSheet({ type: "wallet" })}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1.5 text-xs font-bold tabular-nums text-white backdrop-blur transition active:scale-95"
        >
          <Wallet className="h-3.5 w-3.5 text-[#FFDD00]" />
          <span>${animatedBal.toFixed(2)}</span>
          <span className="text-white/55 font-normal">
            · ฿{(animatedBal * FX_THB_PER_USD).toFixed(0)}
          </span>
        </button>

        <button
          type="button"
          aria-label="History"
          onClick={() => setSheet({ type: "history" })}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white transition active:scale-90"
        >
          <Clock className="h-4 w-4" />
        </button>
      </div>

      {/* SEGMENTED SCAN | MY CODE TOGGLE */}
      <div className="z-10 mx-auto mt-1 flex rounded-full bg-white/12 p-1 text-xs font-semibold backdrop-blur">
        {(
          [
            ["scan", "Scan"],
            ["mycode", "My Code"],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => setScanMode(mode)}
            className={`rounded-full px-5 py-1.5 transition ${
              scanMode === mode ? "bg-[#FFDD00] text-[#111111]" : "text-white/75"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* CENTER SCANNER / RECEIVE QR */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-6">
        {scanMode === "scan" ? (
          <>
            <div className="relative flex h-60 w-60 items-center justify-center">
              {/* Crisp corner brackets */}
              <span className="absolute top-0 left-0 h-8 w-8 rounded-tl-2xl border-t-[3px] border-l-[3px] border-[#FFDD00]" />
              <span className="absolute top-0 right-0 h-8 w-8 rounded-tr-2xl border-t-[3px] border-r-[3px] border-[#FFDD00]" />
              <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-2xl border-b-[3px] border-l-[3px] border-[#FFDD00]" />
              <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-2xl border-b-[3px] border-r-[3px] border-[#FFDD00]" />

              <div className="bf-scan-beam absolute inset-x-4 top-0 h-0.5 rounded-full bg-[#FFDD00] shadow-[0_0_12px_#FFDD00]" />
              <QrCode className="h-14 w-14 text-white/20" />
            </div>
            <p className="mt-4 text-xs font-medium text-white/75">
              Point at any Thai PromptPay QR
            </p>
          </>
        ) : (
          <div className="bf-fade-slide w-full max-w-[270px] rounded-3xl bg-[#FAF9F2] p-6 text-center text-[#111111] shadow-2xl space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
              Receive USDC
            </p>
            <div className="mx-auto flex h-40 w-40 items-center justify-center rounded-2xl bg-white ring-1 ring-black/10">
              <QrCode className="h-28 w-28 text-[#111111]" />
            </div>
            <p className="font-mono text-[11px] text-[#6B7280] break-all">
              45LmeKA3...FaMWUrF
            </p>
          </div>
        )}
      </div>

      {/* BOTTOM 1-HANDED THUMB DOCK */}
      <div className="z-10 shrink-0 rounded-t-[28px] bg-[#FAF9F2] px-4 pt-4 pb-5 text-[#111111]">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
            Tap to simulate scan
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Flashlight"
              onClick={() => setFlashOn((v) => !v)}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-90 ${
                flashOn ? "bg-[#FFDD00] text-[#111111]" : "bg-white text-[#6B7280] ring-1 ring-black/10"
              }`}
            >
              <Flashlight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Upload QR"
              onClick={() => handleSelectQr(samples[0])}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#6B7280] ring-1 ring-black/10 transition active:scale-90"
            >
              <ImagePlus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {samples.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSelectQr(s)}
              className="rounded-2xl bg-white p-3 text-left ring-1 ring-black/8 transition active:scale-95"
            >
              <span className="text-lg">{s.emoji}</span>
              <p className="mt-1 truncate text-xs font-bold text-[#111111]">
                {s.label.split(" ")[0]}
              </p>
              <p className="text-[10px] text-[#6B7280]">{s.sub}</p>
            </button>
          ))}
        </div>
      </div>

      {/* BOTTOM SHEETS */}
      {sheet && (
        <div className="absolute inset-0 z-40 flex items-end bg-black/50 backdrop-blur-[2px]">
          <div className="bf-sheet-up w-full rounded-t-[28px] bg-[#FAF9F2] p-5 text-[#111111] shadow-2xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-black/15" />

            {/* STATIC QR NUMPAD SHEET (Moreta Pay style) */}
            {sheet.type === "amount" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">
                    {sheet.qr.emoji} {sheet.qr.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white ring-1 ring-black/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="text-center">
                  <p className="text-5xl font-extrabold tabular-nums">฿{amountStr}</p>
                  <p className="mt-1 text-xs tabular-nums text-[#6B7280]">
                    ≈ ${((Number.parseFloat(amountStr) || 0) / FX_THB_PER_USD).toFixed(2)} USD
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {["100", "200", "500"].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setAmountStr(v)}
                      className={`rounded-full py-1.5 text-xs font-bold tabular-nums transition ${
                        amountStr === v
                          ? "bg-[#FFDD00] text-[#111111] ring-1 ring-[#111111]"
                          : "bg-white text-[#111111] ring-1 ring-black/10"
                      }`}
                    >
                      ฿{v}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-center">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "del"].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressDigit(k)}
                      className="flex h-11 items-center justify-center rounded-xl bg-white text-lg font-bold tabular-nums ring-1 ring-black/6 transition active:scale-90"
                    >
                      {k === "del" ? <Delete className="h-4 w-4" /> : k}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!Number(amountStr) || Number(amountStr) <= 0}
                  onClick={() =>
                    setSheet({
                      type: "confirm",
                      qr: sheet.qr,
                      amountThb: Number.parseFloat(amountStr),
                    })
                  }
                  className="w-full rounded-full bg-[#FFDD00] py-3.5 text-sm font-bold text-[#111111] transition active:scale-[0.98] disabled:opacity-40"
                >
                  Continue
                </button>
              </div>
            )}

            {/* MORETA-STYLE SLIDE TO PAY SHEET */}
            {sheet.type === "confirm" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                    Review &amp; Slide
                  </span>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white ring-1 ring-black/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="text-center">
                  <p className="text-4xl font-extrabold tabular-nums">
                    {sheet.amountThb.toFixed(0)} THB
                  </p>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    to {sheet.qr.emoji} {sheet.qr.label}
                  </p>
                </div>

                <div className="divide-y divide-black/6 rounded-2xl bg-white px-4 text-xs ring-1 ring-black/6">
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">From</span>
                    <span className="font-semibold tabular-nums">
                      BahtFlow (${balanceUsd.toFixed(2)})
                    </span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">Exchange rate</span>
                    <span className="font-semibold tabular-nums">1 USD = ฿{FX_THB_PER_USD}</span>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <span className="text-[#6B7280]">You&apos;ll pay exactly</span>
                    <span className="font-bold tabular-nums">
                      ${(sheet.amountThb / FX_THB_PER_USD).toFixed(2)} USD
                    </span>
                  </div>
                </div>

                <SlideToPayButton
                  label={`Slide to pay ฿${sheet.amountThb.toFixed(0)}`}
                  loading={paying}
                  onComplete={() => completeSlidePay(sheet.qr, sheet.amountThb)}
                />
              </div>
            )}

            {/* PAID RECEIPT */}
            {sheet.type === "paid" && (
              <div className="space-y-4 py-2 text-center">
                <AnimatedPaidCheck />
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#10B981]">
                    PromptPay Settled
                  </p>
                  <p className="mt-1 text-3xl font-extrabold tabular-nums">
                    ฿{sheet.tx.amountThb.toFixed(2)}
                  </p>
                  <p className="mt-1 text-xs text-[#6B7280]">
                    {sheet.tx.merchant} · ${sheet.tx.amountUsd.toFixed(2)} USD · Ref {sheet.tx.ref}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="w-full rounded-full bg-[#FFDD00] py-3.5 text-sm font-bold text-[#111111]"
                >
                  Back to scanner
                </button>
              </div>
            )}

            {/* WALLET & TOP-UP SHEET */}
            {sheet.type === "wallet" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold">Wallet</h3>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white ring-1 ring-black/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="rounded-2xl bg-white p-4 ring-1 ring-black/6">
                  <p className="text-xs text-[#6B7280]">Balance</p>
                  <p className="text-3xl font-extrabold tabular-nums">${balanceUsd.toFixed(2)}</p>
                  <p className="text-xs tabular-nums text-[#6B7280]">
                    ≈ ฿{(balanceUsd * FX_THB_PER_USD).toFixed(0)} THB
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[20, 50, 100].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => quickTopUp(amt)}
                      className="flex items-center justify-center gap-1 rounded-full bg-[#FFDD00] py-2.5 text-xs font-bold text-[#111111] transition active:scale-95"
                    >
                      <Plus className="h-3.5 w-3.5" />${amt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* HISTORY SHEET */}
            {sheet.type === "history" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold">Recent Activity</h3>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white ring-1 ring-black/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="max-h-72 divide-y divide-black/6 overflow-y-auto rounded-2xl bg-white px-4 ring-1 ring-black/6">
                  {txs.map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between py-3">
                      <div className="flex items-center gap-3">
                        <span className="text-lg">{tx.emoji}</span>
                        <div>
                          <p className="text-xs font-bold">{tx.merchant}</p>
                          <p className="text-[11px] text-[#6B7280]">{tx.time}</p>
                        </div>
                      </div>
                      <span className="text-xs font-bold tabular-nums">
                        {tx.kind === "topup"
                          ? `+$${tx.amountUsd.toFixed(2)}`
                          : `-฿${tx.amountThb.toFixed(0)}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </MobileAppShell>
  );
}
