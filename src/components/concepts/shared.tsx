"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { getThaiQrFixtures, parseThaiPromptPayQr, type ParsedPromptPayQr } from "@/lib/promptpay";

export const FX_THB_PER_USD = 33.85;

export interface ConceptTx {
  id: string;
  merchant: string;
  subtitle: string;
  amountThb: number;
  amountUsd: number;
  time: string;
  emoji: string;
  ref: string;
  kind: "pay" | "topup";
}

export const INITIAL_TXS: ConceptTx[] = [
  {
    id: "tx-1",
    merchant: "Sukhumvit Roasters",
    subtitle: "PromptPay QR",
    amountThb: 85,
    amountUsd: 2.51,
    time: "2m ago",
    emoji: "☕",
    ref: "BF-8F2A",
    kind: "pay",
  },
  {
    id: "tx-2",
    merchant: "Silom Noodle House",
    subtitle: "PromptPay QR",
    amountThb: 120,
    amountUsd: 3.55,
    time: "Yesterday",
    emoji: "🍜",
    ref: "BF-4C19",
    kind: "pay",
  },
  {
    id: "tx-3",
    merchant: "Added via Apple Pay",
    subtitle: "Instant top-up",
    amountThb: 1692.5,
    amountUsd: 50,
    time: "2d ago",
    emoji: "💳",
    ref: "BF-TOP1",
    kind: "topup",
  },
];

export interface SampleQrOption {
  id: string;
  emoji: string;
  label: string;
  sub: string;
  qr: string;
  parsed: ParsedPromptPayQr;
}

export function getSampleQrs(): SampleQrOption[] {
  const fixtures = getThaiQrFixtures();
  return [
    {
      id: "coffee",
      emoji: "☕",
      label: "Sukhumvit Roasters",
      sub: "Enter amount",
      qr: fixtures[1].qr,
      parsed: parseThaiPromptPayQr(fixtures[1].qr),
    },
    {
      id: "noodle",
      emoji: "🍜",
      label: "Silom Noodle House",
      sub: "฿245.50",
      qr: fixtures[0].qr,
      parsed: parseThaiPromptPayQr(fixtures[0].qr),
    },
    {
      id: "mango",
      emoji: "🥭",
      label: "Mae Varee Mango",
      sub: "Enter amount",
      qr: fixtures[2].qr,
      parsed: parseThaiPromptPayQr(fixtures[2].qr),
    },
  ];
}

/** Smoothly interpolates numeric balance changes for native count-up/down feel. */
export function useAnimatedNumber(target: number, durationMs = 450): number {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    const start = prevRef.current;
    const diff = target - start;
    if (Math.abs(diff) < 0.005) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(start + diff * eased);
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
        setDisplay(target);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return display;
}

/** Full-viewport native mobile shell (fills 100dvh on phones, crisp frame on desktop). */
export function MobileAppShell({
  activeConcept,
  children,
  darkBg = false,
}: {
  activeConcept: "a" | "b" | "c" | "d" | "d2";
  children: ReactNode;
  darkBg?: boolean;
}) {
  const showDevSwitcher =
    activeConcept !== "d2" && process.env.NODE_ENV === "development";

  return (
    <div className="min-h-[100dvh] w-full bg-[#ECEAE0] sm:flex sm:items-center sm:justify-center sm:p-4">
      {/* Desktop-only switcher bar: local development prototypes only (never shown on Concept D2 or public builds) */}
      {showDevSwitcher && (
        <div className="hidden sm:flex fixed top-3 left-1/2 -translate-x-1/2 z-50 items-center gap-1 rounded-full bg-white/95 px-2 py-1 text-[11px] font-semibold text-[#111111] shadow-md ring-1 ring-black/10 backdrop-blur">
          {(
            [
              ["/concepts/d", "D · Hybrid ★", "d"],
              ["/concepts/d2", "D2 · Refined", "d2"],
              ["/concepts/a", "A · Global", "a"],
              ["/concepts/b", "B · Numpad", "b"],
              ["/concepts/c", "C · Scan-First", "c"],
              ["/app", "Orig /app", "orig"],
            ] as const
          ).map(([href, label, key]) => (
            <Link
              key={key}
              href={href}
              className={`rounded-full px-2.5 py-1 transition ${
                activeConcept === key
                  ? "bg-[#FFDD00] text-[#111111]"
                  : "text-[#6B7280] hover:text-[#111111]"
              }`}
            >
              {label}
            </Link>
          ))}
        </div>
      )}

      <div
        className={`relative flex h-[100dvh] w-full flex-col overflow-hidden sm:h-[min(844px,92dvh)] sm:max-w-[390px] sm:rounded-[38px] sm:shadow-[0_24px_70px_rgba(0,0,0,0.18)] sm:ring-1 sm:ring-black/10 ${
          darkBg ? "bg-[#111111] text-white" : "bg-[#FAF9F2] text-[#111111]"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

export function AnimatedPaidCheck() {
  return (
    <div className="bf-check-pop mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#10B981]/15">
      <svg className="h-8 w-8 text-[#10B981]" viewBox="0 0 24 24" fill="none">
        <path
          d="M5 13l4 4L19 7"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="bf-check-stroke"
        />
      </svg>
    </div>
  );
}

/** Tactile Slide-to-Pay pill (Moreta Pay ergonomics) with pointer/touch drag. */
export function SlideToPayButton({
  label,
  disabled,
  loading,
  onComplete,
}: {
  label: string;
  disabled?: boolean;
  loading?: boolean;
  onComplete: () => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);

  useEffect(() => {
    if (!loading) setDragX(0);
  }, [loading]);

  function maxTravel(): number {
    if (!trackRef.current) return 220;
    return Math.max(120, trackRef.current.clientWidth - 60);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (disabled || loading) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    startXRef.current = e.clientX - dragX;
    setDragging(true);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragging) return;
    const next = Math.max(0, Math.min(maxTravel(), e.clientX - startXRef.current));
    setDragX(next);
  }

  function onPointerUp() {
    if (!dragging) return;
    setDragging(false);
    const max = maxTravel();
    if (dragX >= max * 0.78) {
      setDragX(max);
      onComplete();
    } else {
      setDragX(0);
    }
  }

  const progress = Math.min(1, dragX / maxTravel());

  return (
    <div
      ref={trackRef}
      className={`relative flex h-14 w-full select-none items-center justify-center overflow-hidden rounded-full bg-[#111111] p-1.5 shadow-lg ${
        disabled ? "opacity-40" : ""
      }`}
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-[#FFDD00]/25 transition-none"
        style={{ width: `${Math.max(0, dragX + 48)}px` }}
      />
      <span
        className="pointer-events-none text-sm font-bold text-white transition-opacity"
        style={{ opacity: loading ? 1 : Math.max(0.2, 1 - progress * 1.2) }}
      >
        {loading ? "Settling PromptPay..." : label}
      </span>

      <button
        type="button"
        aria-label={label}
        disabled={disabled || loading}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ transform: `translateX(${dragX}px)` }}
        className={`absolute left-1.5 flex h-11 w-11 touch-none items-center justify-center rounded-full bg-[#FFDD00] text-[#111111] shadow-md ${
          dragging ? "" : "transition-transform duration-200"
        }`}
      >
        {loading ? <Check className="h-5 w-5 animate-pulse" /> : <ArrowRight className="h-5 w-5" />}
      </button>
    </div>
  );
}
