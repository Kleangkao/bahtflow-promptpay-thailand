"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, RefreshCw } from "lucide-react";
import type { NormalizedOnRampQuote, OnRampCountry, OnRampFiatCurrency } from "@/lib/onramp/types";
import type { Locale } from "@/lib/i18n";

const USD_AMOUNTS = [20, 50, 100];
const THB_AMOUNTS = [1000, 2000, 5000];

export function CardTopUpSection({
  walletAddress,
  locale = "en",
}: {
  walletAddress: string | null;
  locale?: Locale;
}) {
  const isTh = locale === "th";
  const [country, setCountry] = useState<OnRampCountry>("US");
  const [fiatCurrency, setFiatCurrency] = useState<OnRampFiatCurrency>("USD");
  const [fiatAmount, setFiatAmount] = useState<number>(50);
  const [quotes, setQuotes] = useState<NormalizedOnRampQuote[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQuotes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/onramp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quotes",
          fiatCurrency,
          fiatAmount,
          chain: "solana",
          paymentMethod: "CARD",
          country,
        }),
      });
      const data = (await res.json()) as { quotes?: NormalizedOnRampQuote[]; error?: string };
      if (!res.ok) {
        setError(data.error || "Unable to load card rates.");
      } else {
        setQuotes(data.quotes ?? []);
      }
    } catch {
      setError("Network error loading card rates.");
    } finally {
      setLoading(false);
    }
  }, [country, fiatCurrency, fiatAmount]);

  useEffect(() => {
    loadQuotes();
  }, [loadQuotes]);

  const handleCountryChange = (next: OnRampCountry) => {
    setCountry(next);
    if (next === "TH") {
      setFiatCurrency("THB");
      setFiatAmount(2000);
    } else {
      setFiatCurrency("USD");
      setFiatAmount(50);
    }
  };

  const amountPresets = fiatCurrency === "THB" ? THB_AMOUNTS : USD_AMOUNTS;

  return (
    <div className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent space-y-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] text-[#111111]">
            <CreditCard className="h-4 w-4 stroke-[1.75]" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[#111111]">
              {isTh ? "ซื้อ USDC ด้วยบัตร" : "Buy USDC with card"}
            </p>
            <p className="truncate text-[11px] text-[#6B7280]">
              {isTh ? "อัตราประมาณการ · เติมเงินผ่านบัตร" : "Estimated rates · Card top-up"}
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label={isTh ? "อัปเดตเรตบัตร" : "Refresh card quotes"}
          onClick={loadQuotes}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF9F2] text-[#111111]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Region selector */}
      <div className="flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            { code: "US", label: "US" },
            { code: "GB", label: "UK" },
            { code: "SG", label: "SG" },
            { code: "TH", label: isTh ? "ไทย" : "Thailand" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.code}
            type="button"
            onClick={() => handleCountryChange(opt.code)}
            className={`min-h-[34px] whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-medium ${
              country === opt.code
                ? "bg-[#111111] text-white"
                : "bg-[#FAF9F2] text-[#6B7280] hover:text-[#111111]"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Quick amount selector + custom amount */}
      <div className="flex items-center gap-1.5">
        {amountPresets.map((amt) => (
          <button
            key={amt}
            type="button"
            onClick={() => setFiatAmount(amt)}
            className={`min-h-[36px] flex-1 whitespace-nowrap rounded-2xl py-2 text-[11px] font-medium tabular-nums ${
              fiatAmount === amt
                ? "bg-[#FFDD00] text-[#111111]"
                : "bg-[#FAF9F2] text-[#6B7280] hover:text-[#111111]"
            }`}
          >
            {fiatCurrency === "THB" ? `฿${amt.toLocaleString()}` : `$${amt}`}
          </button>
        ))}
        <div className="relative w-24 shrink-0">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#6B7280]">
            {fiatCurrency === "THB" ? "฿" : "$"}
          </span>
          <input
            type="number"
            inputMode="decimal"
            min={fiatCurrency === "THB" ? 300 : 10}
            max={fiatCurrency === "THB" ? 200000 : 5000}
            aria-label={isTh ? "ระบุจำนวนเงิน" : "Custom card amount"}
            value={fiatAmount || ""}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0) setFiatAmount(v);
            }}
            className="min-h-[36px] w-full rounded-2xl bg-[#FAF9F2] pl-6 pr-2 py-1.5 text-base font-medium tabular-nums text-[#111111] outline-none sm:text-[11px]"
          />
        </div>
      </div>

      {error && <p className="text-[11px] text-rose-600">{error}</p>}

      {loading && quotes.length === 0 ? (
        <div className="space-y-2 py-1">
          <div className="h-10 rounded-2xl bg-[#FAF9F2] animate-pulse" />
          <div className="h-10 rounded-2xl bg-[#FAF9F2] animate-pulse" />
        </div>
      ) : (
        <div className="divide-y divide-black/6">
          {quotes.map((q) => (
            <div key={q.providerId} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-medium text-[#111111]">{q.displayName}</p>
                <p className="truncate text-[11px] text-[#6B7280]">
                  {q.available
                    ? `${isTh ? "ขั้นต่ำ" : "Min"} ${q.minPurchaseLabel} · ${isTh ? "ค่าธรรมเนียม" : "Fee"} ~${q.effectiveFeePercent?.toFixed(1) ?? "?"}%`
                    : country === "TH" && q.providerId === "coinbase-onramp"
                      ? isTh
                        ? "ยังไม่รองรับบัตรไทย"
                        : "Not available for Thai cards yet"
                      : isTh
                        ? "ไม่รองรับสำหรับบัตรที่เลือก"
                        : "Unavailable for selected card"}
                </p>
              </div>
              <div className="shrink-0 text-right">
                {q.available && q.usdcReceived !== null ? (
                  <div>
                    <p className="font-semibold tabular-nums text-[#111111]">
                      ~{q.usdcReceived.toFixed(2)} USDC
                    </p>
                    <p className="text-[10px] text-[#6B7280]">
                      {isTh ? "เร็วๆ นี้" : "Opening soon"}
                    </p>
                  </div>
                ) : (
                  <span className="rounded-full bg-[#FAF9F2] px-2.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                    {isTh ? "ไม่พร้อมใช้งาน" : "Unavailable"}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-[10px] leading-relaxed text-[#6B7280]">
        {walletAddress
          ? isTh
            ? "เมื่อเปิดให้บริการ ชำระด้วยบัตรจะส่ง USDC เข้ากระเป๋าของคุณโดยตรง"
            : "Card purchases will deliver USDC directly to your wallet once partner checkout is enabled."
          : isTh
            ? "เชื่อมต่อกระเป๋าก่อนเพื่อรับ USDC จากการเติมด้วยบัตร"
            : "Connect a wallet first to receive card-purchased USDC."}
      </p>
    </div>
  );
}
