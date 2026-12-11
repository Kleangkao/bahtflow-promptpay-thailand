"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Coffee,
  QrCode,
  ShieldCheck,
  Sparkles,
  Utensils,
  Zap,
} from "lucide-react";
import { DFLOW_TOKENS } from "@/lib/dflow/swap-engine";
import { DEMO_MAINNET_BALANCES } from "@/lib/dev-preview-fixture";
import { DirectionDWebGLStage } from "./DirectionDWebGLStage";
import { LandingInteractiveDemo } from "./LandingInteractiveDemo";
import {
  AvailabilitySection,
  BahtFlowWordmark,
  CoinGeckoAttributionPill,
} from "./LandingShared";

gsap.registerPlugin(ScrollTrigger);

interface Beat {
  id: string;
  num: string;
  eyebrow: string;
  title: string;
  body: string;
  metric: string;
  img: string;
  alt: string;
  tiltY: number;
  tiltX: number;
}

const BEATS: Beat[] = [
  {
    id: "gap",
    num: "01",
    eyebrow: "The Gap",
    title: "Your wallet holds crypto. Thailand pays with PromptPay.",
    body: "From morning iced coffee to night market stalls, Thai checkout is a two-second QR scan. BahtFlow brings your existing crypto into that exact habit.",
    metric: "Crypto in · Thai Baht out",
    img: "/screenshots/01-home-wallet.png",
    alt: "BahtFlow Home wallet screen",
    tiltY: -7,
    tiltX: 3,
  },
  {
    id: "coingecko",
    num: "02",
    eyebrow: "CoinGecko Power",
    title: "Know your real Baht spending power before you scan.",
    body: "Live CoinGecko valuations and historical charts turn SOL and USDC balances into clear USD and THB purchasing power—distinct from checkout quotes.",
    metric: "Live USD & THB valuations",
    img: "/screenshots/02-assets-coingecko.png",
    alt: "BahtFlow Assets powered by CoinGecko",
    tiltY: 5,
    tiltX: 2,
  },
  {
    id: "scan",
    num: "03",
    eyebrow: "Scan & Review",
    title: "One calm review card. Zero hidden math.",
    body: "Load or scan a supported PromptPay QR, see the exact Thai Baht amount, verify your funding route, and confirm in seconds.",
    metric: "฿480.00 reviewed upfront",
    img: "/screenshots/04-review-confirm.png",
    alt: "BahtFlow PromptPay Review & Confirm screen",
    tiltY: -4,
    tiltX: 4,
  },
  {
    id: "routing",
    num: "04",
    eyebrow: "Smart Routing",
    title: "DFlow swaps when needed. Candide Kora handles 0-SOL gas.",
    body: "Smart Funding checks spendable USDC first. If you hold SOL, DFlow converts only what is needed—while Candide Kora covers supported Solana gas in USDC.",
    metric: "0 SOL required for gas",
    img: "/screenshots/05-simulated-receipt.png",
    alt: "BahtFlow simulated payment receipt with 0-SOL gas",
    tiltY: 6,
    tiltX: -2,
  },
  {
    id: "after",
    num: "05",
    eyebrow: "Stateful Proof",
    title: "Balance, receipt, and Activity update together.",
    body: "Every simulated payment updates your demo wallet balance and Activity history immediately so you can verify the complete journey.",
    metric: "End-to-end stateful demo",
    img: "/screenshots/06-home-after.png",
    alt: "BahtFlow Home updated after simulated payment",
    tiltY: 0,
    tiltX: 0,
  },
];

const MARQUEE_ITEMS = [
  "Morning Coffee · ฿95",
  "Pad Kra Pao Lunch · ฿480",
  "Chatuchak Market · ฿1,250",
  "CoinGecko Live THB",
  "Candide Kora · 0 SOL Gas",
  "DFlow Auto-Convert",
  "PromptPay QR Ready",
];

export function DirectionDExperience() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);
  const beatRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activeBeat, setActiveBeat] = useState(0);
  const [rates, setRates] = useState({ usdcThb: 33.85, solThb: 1983.27 });

  useEffect(() => {
    let mounted = true;
    fetch("/api/market-data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "valuate",
        assets: [
          {
            chain: "solana",
            addressOrMint: DFLOW_TOKENS.USDC.mint,
            symbol: "USDC",
            balanceUi: DEMO_MAINNET_BALANCES.usdc,
          },
          {
            chain: "solana",
            addressOrMint: DFLOW_TOKENS.SOL.mint,
            symbol: "SOL",
            balanceUi: DEMO_MAINNET_BALANCES.sol,
          },
        ],
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            fxUsdToThb?: number;
            items?: Array<{ symbol: string; priceThb: number | null }>;
          } | null
        ) => {
          if (!mounted || !data) return;
          const usdcThb =
            data.items?.find((i) => i.symbol === "USDC")?.priceThb ??
            data.fxUsdToThb ??
            33.85;
          const solThb =
            data.items?.find((i) => i.symbol === "SOL")?.priceThb ?? 1983.27;
          setRates({
            usdcThb: Number(usdcThb.toFixed(2)),
            solThb: Number(solThb.toFixed(2)),
          });
        }
      )
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.from(".d-hero-stagger", {
        y: 36,
        opacity: 0,
        duration: 0.85,
        stagger: 0.1,
        ease: "power3.out",
      });

      gsap.from(".d-bridge-reveal", {
        clipPath: "inset(0 100% 0 0 round 32px)",
        duration: 1.0,
        ease: "power3.inOut",
        scrollTrigger: {
          trigger: ".d-bridge-reveal",
          start: "top 80%",
          once: true,
        },
      });

      gsap.fromTo(
        ".d-rail-pulse",
        { strokeDashoffset: 180 },
        {
          strokeDashoffset: 0,
          duration: 1.6,
          repeat: -1,
          ease: "none",
        }
      );

      beatRefs.current.forEach((el, idx) => {
        if (!el) return;
        ScrollTrigger.create({
          trigger: el,
          start: "top 55%",
          end: "bottom 45%",
          onEnter: () => setActiveBeat(idx),
          onEnterBack: () => setActiveBeat(idx),
        });
      });
    }, rootRef);

    return () => ctx.revert();
  }, []);

  function handleCardMove(e: React.PointerEvent<HTMLDivElement>) {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * 18;
    const rotX = (py - 0.5) * -18;
    card.style.transform = `perspective(1200px) rotateX(${rotX}deg) rotateY(${rotY}deg) scale3d(1.02,1.02,1.02)`;
    if (glareRef.current) {
      glareRef.current.style.background = `radial-gradient(circle at ${px * 100}% ${py * 100}%, rgba(255,255,255,0.45), transparent 58%)`;
    }
  }

  function handleCardLeave() {
    if (cardRef.current) {
      cardRef.current.style.transform =
        "perspective(1200px) rotateX(0deg) rotateY(0deg) scale3d(1,1,1)";
    }
    if (glareRef.current) {
      glareRef.current.style.background = "transparent";
    }
  }

  const currentBeat = BEATS[activeBeat] ?? BEATS[0];

  return (
    <div ref={rootRef} className="min-h-screen bg-[#FAF9F2] text-[#111111]">
      {/* ACT 1: DARK WEBGL HERO */}
      <section className="relative overflow-hidden bg-[#111111] text-white">
        <DirectionDWebGLStage />

        <div className="relative z-10 mx-auto max-w-6xl px-5 pb-20 pt-6 sm:pb-28">
          <header className="flex items-center justify-between gap-4 pb-12 sm:pb-16">
            <BahtFlowWordmark dark />
            <div className="flex items-center gap-2.5">
              <Link
                href="#live-sandbox"
                className="hidden sm:inline-flex items-center rounded-full bg-white/10 px-4 py-2 text-xs font-medium text-white/90 hover:bg-white/16 backdrop-blur"
              >
                Try Simulator
              </Link>
              <Link
                href="/preview"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-4 py-2 text-xs font-semibold text-[#111111] transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                Open /preview
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </header>

          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-6">
              <div className="d-hero-stagger inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-3.5 py-1.5 text-xs font-medium text-[#FFDD00] backdrop-blur">
                <Sparkles className="h-3.5 w-3.5" />
                <span>WebGL Interactive Experience · Thailand PromptPay</span>
              </div>

              <h1 className="d-hero-stagger text-5xl font-semibold leading-[1.02] tracking-[-0.035em] sm:text-7xl">
                Crypto in.
                <br />
                <span className="text-[#FFDD00]">Thai Baht out.</span>
              </h1>

              <p className="d-hero-stagger max-w-xl text-base leading-relaxed text-white/75 sm:text-lg">
                Make crypto useful beyond the wallet. BahtFlow connects your
                Solana holdings to everyday PromptPay QRs across Thailand—with
                live CoinGecko purchasing power and 0-SOL gas abstraction.
              </p>

              {/* Live CoinGecko Readout Bar */}
              <div className="d-hero-stagger flex flex-wrap items-center gap-3 pt-1">
                <div className="inline-flex items-center gap-3 rounded-2xl border border-white/12 bg-white/8 px-4 py-2.5 text-xs backdrop-blur tabular-nums">
                  <span className="text-white/60">Live CoinGecko</span>
                  <span className="font-semibold text-white">
                    1 USDC ≈ ฿{rates.usdcThb.toFixed(2)}
                  </span>
                  <span className="text-white/30">·</span>
                  <span className="font-semibold text-[#FFDD00]">
                    1 SOL ≈ ฿{rates.solThb.toLocaleString("en-US")}
                  </span>
                </div>
                <CoinGeckoAttributionPill dark />
              </div>

              <div className="d-hero-stagger flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/preview"
                  className="inline-flex items-center gap-2 rounded-full bg-[#FFDD00] px-7 py-3.5 text-sm font-semibold text-[#111111] shadow-[0_12px_34px_rgba(255,221,0,0.28)] transition-transform duration-150 ease-out active:scale-[0.96]"
                >
                  Launch Interactive Demo
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="#story-stage"
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/6 px-6 py-3.5 text-sm font-medium text-white backdrop-blur transition-transform duration-150 ease-out active:scale-[0.96]"
                >
                  Explore the 3D Story
                </Link>
              </div>
            </div>

            {/* Interactive 3D Tilting BahtFlow Card */}
            <div className="lg:col-span-5 flex justify-center">
              <div
                ref={cardRef}
                onPointerMove={handleCardMove}
                onPointerLeave={handleCardLeave}
                style={{ transition: "transform 220ms cubic-bezier(0.2,0,0,1)" }}
                className="relative w-full max-w-[380px] cursor-pointer rounded-[32px] bg-[#FFDD00] p-7 text-[#111111] shadow-[0_30px_80px_rgba(0,0,0,0.55)] select-none overflow-hidden"
              >
                <div
                  ref={glareRef}
                  className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                />

                <div className="relative z-10 space-y-6">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-3 py-1 text-[11px] font-semibold text-[#FFDD00]">
                      <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                      PromptPay Ready
                    </span>
                    <QrCode className="h-6 w-6 text-[#111111]" />
                  </div>

                  <div>
                    <div className="text-xs font-medium text-[#111111]/70">
                      Demo Spendable Power
                    </div>
                    <div className="mt-1 text-4xl font-semibold tracking-[-0.03em] tabular-nums">
                      ฿{(DEMO_MAINNET_BALANCES.usdc * rates.usdcThb).toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div className="mt-1 text-xs font-medium text-[#111111]/75 tabular-nums">
                      {DEMO_MAINNET_BALANCES.usdc.toFixed(2)} USDC · 0 SOL gas via Kora
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-2">
                    <div className="rounded-2xl bg-white/80 p-3 backdrop-blur">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#4B5563]">
                        <Coffee className="h-3.5 w-3.5 text-[#111111]" />
                        Coffee
                      </div>
                      <div className="mt-1 text-sm font-semibold tabular-nums">
                        ฿95.00
                      </div>
                    </div>
                    <div className="rounded-2xl bg-white/80 p-3 backdrop-blur">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#4B5563]">
                        <Utensils className="h-3.5 w-3.5 text-[#111111]" />
                        Lunch
                      </div>
                      <div className="mt-1 text-sm font-semibold tabular-nums">
                        ฿480.00
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ACT 2: KINETIC YELLOW MARQUEE */}
      <div className="overflow-hidden border-y border-black/10 bg-[#FFDD00] py-3.5">
        <div className="flex w-max animate-[bfMarquee_26s_linear_infinite] motion-reduce:animate-none gap-8 text-xs font-semibold uppercase tracking-[0.08em] text-[#111111]">
          {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, idx) => (
            <span key={idx} className="inline-flex items-center gap-3 whitespace-nowrap">
              <span>{item}</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[#111111]" />
            </span>
          ))}
        </div>
      </div>

      {/* ACT 2B: CLIP-PATH TENSION BRIDGE */}
      <section className="mx-auto max-w-6xl px-5 py-16 sm:py-20">
        <div className="d-bridge-reveal rounded-[32px] bg-white p-7 sm:p-12 shadow-[0_12px_40px_rgba(0,0,0,0.04)] border border-black/6">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#6B7280]">
                The Real-World Gap
              </p>
              <h2 className="text-3xl sm:text-5xl font-semibold tracking-[-0.025em] leading-[1.1]">
                Owning crypto is easy. Spending it at a Thai café isn’t.
              </h2>
              <p className="text-sm sm:text-base leading-relaxed text-[#4B5563]">
                You shouldn’t have to convert days ahead on an exchange or hold
                extra gas tokens just to pay a ฿480 PromptPay QR. BahtFlow turns
                your crypto into everyday spending power in one calm flow.
              </p>
            </div>
            <div className="lg:col-span-5 grid gap-3">
              <div className="rounded-2xl bg-[#FAF9F2] p-5 border border-black/6">
                <div className="text-xs font-semibold text-[#111111]">
                  CoinGecko Purchasing Power
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                  Live USD &amp; THB valuations so you know what you can spend
                  before scanning—never disguised as a settlement quote.
                </p>
              </div>
              <div className="rounded-2xl bg-[#111111] p-5 text-white">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#FFDD00]">
                  <Zap className="h-3.5 w-3.5" />
                  Candide Kora + DFlow
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white/75">
                  Auto-convert supported Solana tokens when needed and cover
                  supported network fees in USDC with 0 SOL.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ACT 3: SCROLL-CHOREOGRAPHED 3D STAGE + SPATIAL RAIL */}
      <section
        id="story-stage"
        className="scroll-mt-16 bg-[#111111] py-20 text-white"
      >
        <div className="mx-auto max-w-6xl px-5">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-12 border-b border-white/10">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#FFDD00]">
                Interactive Product Story
              </p>
              <h2 className="mt-1.5 text-3xl sm:text-5xl font-semibold tracking-[-0.025em]">
                Five beats from wallet to Thai receipt
              </h2>
            </div>
            <CoinGeckoAttributionPill dark />
          </div>

          <div className="mt-12 grid gap-10 lg:grid-cols-12 lg:items-start">
            {/* Left scrolling chapters */}
            <div className="lg:col-span-6 space-y-6">
              {BEATS.map((beat, idx) => {
                const isActive = idx === activeBeat;
                return (
                  <div
                    key={beat.id}
                    ref={(el) => {
                      beatRefs.current[idx] = el;
                    }}
                    onClick={() => setActiveBeat(idx)}
                    className={`cursor-pointer rounded-[28px] p-6 sm:p-8 transition-all duration-300 motion-reduce:transition-none border ${
                      isActive
                        ? "bg-white/10 border-[#FFDD00] shadow-[0_16px_44px_rgba(255,221,0,0.08)]"
                        : "bg-white/4 border-white/10 opacity-65 hover:opacity-95"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#FFDD00]">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#FFDD00] text-[#111111]">
                          {beat.num}
                        </span>
                        {beat.eyebrow}
                      </span>
                      <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-white/90">
                        {beat.metric}
                      </span>
                    </div>

                    <h3 className="mt-4 text-xl sm:text-2xl font-semibold tracking-[-0.02em]">
                      {beat.title}
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-white/75">
                      {beat.body}
                    </p>

                    {beat.id === "routing" && (
                      <div className="mt-5 rounded-2xl bg-[#1A1A1A] p-4 border border-white/10">
                        <div className="text-[11px] font-medium text-white/60 mb-2">
                          Spatial Funding Rail
                        </div>
                        <svg
                          viewBox="0 0 420 46"
                          className="w-full h-11 overflow-visible"
                          aria-hidden="true"
                        >
                          <path
                            d="M 16 23 L 404 23"
                            stroke="rgba(255,255,255,0.18)"
                            strokeWidth="2"
                            fill="none"
                          />
                          <path
                            d="M 16 23 L 404 23"
                            stroke="#FFDD00"
                            strokeWidth="2.5"
                            strokeDasharray="18 14"
                            className="d-rail-pulse"
                            fill="none"
                          />
                          <circle cx="24" cy="23" r="6" fill="#FFDD00" />
                          <circle cx="150" cy="23" r="6" fill="#FAF9F2" />
                          <circle cx="276" cy="23" r="6" fill="#10B981" />
                          <circle cx="396" cy="23" r="6" fill="#FFDD00" />
                        </svg>
                        <div className="flex justify-between text-[10px] font-medium text-white/80">
                          <span>Smart Funding</span>
                          <span>DFlow</span>
                          <span>Kora (0 SOL)</span>
                          <span>PromptPay</span>
                        </div>
                      </div>
                    )}

                    {/* Mobile screenshot */}
                    <div className="mt-5 overflow-hidden rounded-[22px] border border-white/15 lg:hidden">
                      <img
                        src={beat.img}
                        alt={beat.alt}
                        className="w-full h-auto block"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right Sticky 3D Phone Stage (Desktop) */}
            <div className="hidden lg:block lg:col-span-6 lg:sticky lg:top-20">
              <div className="rounded-[34px] border border-white/12 bg-gradient-to-b from-white/8 to-white/3 p-8 backdrop-blur">
                <div className="flex items-center justify-between gap-2 mb-6">
                  <span className="text-xs font-medium text-white/75">
                    Beat {currentBeat.num} · {currentBeat.eyebrow}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-3 py-1 text-[11px] font-semibold text-[#111111]">
                    <CheckCircle2 className="h-3 w-3" />
                    {currentBeat.metric}
                  </span>
                </div>

                <div className="flex justify-center py-2">
                  <div
                    style={{
                      transform: `perspective(1400px) rotateY(${currentBeat.tiltY}deg) rotateX(${currentBeat.tiltX}deg)`,
                      transition: "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }}
                    className="relative w-[300px] aspect-[390/844] overflow-hidden rounded-[36px] border-[6px] border-white/20 bg-[#FAF9F2] shadow-[0_32px_70px_rgba(0,0,0,0.5)]"
                  >
                    {BEATS.map((beat, idx) => (
                      <img
                        key={beat.img}
                        src={beat.img}
                        alt={beat.alt}
                        className={`absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-300 motion-reduce:transition-none ${
                          idx === activeBeat ? "opacity-100 z-10" : "opacity-0 z-0"
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-4 text-xs text-white/70">
                  <span>{currentBeat.alt}</span>
                  <Link
                    href="/preview"
                    className="inline-flex items-center gap-1 font-semibold text-[#FFDD00] hover:underline"
                  >
                    Try live in /preview
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ACT 4: LIVE INTERACTIVE SANDBOX */}
      <section
        id="live-sandbox"
        className="mx-auto max-w-6xl scroll-mt-20 px-5 py-16 sm:py-20"
      >
        <LandingInteractiveDemo theme="light" />
      </section>

      {/* ACT 5: AVAILABILITY & YELLOW FINALE */}
      <div className="mx-auto max-w-6xl space-y-12 px-5 pb-20">
        <AvailabilitySection variant="card" />

        <section className="rounded-[34px] bg-[#FFDD00] px-7 py-12 sm:px-12 shadow-[0_16px_48px_rgba(0,0,0,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="space-y-2">
              <h2 className="text-3xl sm:text-5xl font-semibold tracking-[-0.03em]">
                Crypto in. Thai Baht out.
              </h2>
              <p className="max-w-xl text-sm sm:text-base text-[#111111]/80">
                Experience the full QR scanner, live CoinGecko charts, and
                simulated PromptPay receipts in under a minute.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/preview"
                className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-7 py-3.5 text-sm font-semibold text-white shadow-lg transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                <QrCode className="h-4 w-4 text-[#FFDD00]" />
                Launch Interactive Demo
              </Link>
              <Link
                href="/app"
                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-semibold text-[#111111] transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                <ShieldCheck className="h-4 w-4 text-[#10B981]" />
                Open App
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
