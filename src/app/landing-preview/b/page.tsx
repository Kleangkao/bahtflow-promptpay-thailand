import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Layers, QrCode, Sparkles } from "lucide-react";
import { LandingInteractiveDemo } from "@/components/landing/LandingInteractiveDemo";
import {
  AvailabilitySection,
  BahtFlowWordmark,
  CoinGeckoAttributionPill,
  LandingPreviewBar,
} from "@/components/landing/LandingShared";

export const metadata: Metadata = {
  title: "BahtFlow — Direction B · Premium Consumer Fintech",
  description:
    "Make crypto useful beyond the wallet. Precision Thai PromptPay payments powered by CoinGecko, Solana, DFlow, and Candide Kora.",
};

export default function LandingDirectionB() {
  const pillars = [
    {
      index: "01",
      title: "Email or Solana wallet",
      detail:
        "Start in seconds with Coinbase email onboarding or connect Phantom and Seeker directly.",
      img: "/screenshots/01-home-wallet.png",
      caption: "Home · Payment-first balance",
    },
    {
      index: "02",
      title: "Real-time Baht purchasing power",
      detail:
        "CoinGecko translates your Solana holdings into live USD, THB, and 7D/30D price history.",
      img: "/screenshots/03-sol-chart-coingecko.png",
      caption: "Assets · CoinGecko market chart",
    },
    {
      index: "03",
      title: "Transparent checkout & receipt",
      detail:
        "Every THB amount, conversion route, and 0-SOL gas detail is shown clearly before you confirm.",
      img: "/screenshots/05-simulated-receipt.png",
      caption: "Receipt · Simulated PromptPay proof",
    },
  ];

  const pipeline = [
    {
      name: "Smart Funding",
      role: "Route Selection",
      desc: "Prioritizes spendable USDC first before touching volatile assets.",
    },
    {
      name: "DFlow",
      role: "Conversion When Needed",
      desc: "Swaps supported Solana tokens into USDC only when your balance is short.",
    },
    {
      name: "Candide Kora",
      role: "0-SOL Gas Abstraction",
      desc: "Covers supported Solana network fees in USDC instead of requiring SOL.",
    },
    {
      name: "Gaian + PromptPay",
      role: "Thai QR Flow",
      desc: "Pairs familiar Thai QR scanning with a clean, verifiable payment receipt.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F2] text-[#111111]">
      <LandingPreviewBar active="b" />

      {/* Editorial Top Bar */}
      <header className="border-b border-black/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <BahtFlowWordmark />
          <div className="flex items-center gap-3">
            <CoinGeckoAttributionPill />
            <Link
              href="/preview"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white transition-transform duration-150 ease-out active:scale-[0.96]"
            >
              Launch /preview
              <ArrowUpRight className="h-3.5 w-3.5 text-[#FFDD00]" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-24">
        {/* Editorial Hero */}
        <section className="grid gap-10 border-b border-black/10 py-12 sm:py-16 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7 space-y-6">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#6B7280]">
              <span className="rounded-full border border-black/15 px-3 py-1 text-[#111111]">
                Thailand PromptPay
              </span>
              <span>·</span>
              <span>Solana + CoinGecko</span>
            </div>

            <h1 className="text-5xl font-semibold leading-[1.03] tracking-[-0.035em] sm:text-7xl">
              Crypto in.
              <br />
              Thai Baht out.
            </h1>

            <p className="max-w-lg text-base leading-relaxed text-[#4B5563] sm:text-lg">
              Make crypto useful beyond the wallet. BahtFlow turns the crypto
              you already hold into everyday PromptPay spending power across
              Thailand.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/preview"
                className="inline-flex items-center gap-2 rounded-full bg-[#FFDD00] px-6 py-3.5 text-sm font-semibold text-[#111111] shadow-sm transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                Experience Interactive Demo
                <ArrowUpRight className="h-4 w-4" />
              </Link>
              <Link
                href="#studio"
                className="inline-flex items-center gap-2 rounded-full border border-black/15 bg-white px-6 py-3.5 text-sm font-medium text-[#111111] transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                Test Checkout Quote
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-[28px] bg-[#111111] p-6 text-white shadow-[0_20px_50px_rgba(0,0,0,0.14)]">
              <div className="flex items-center justify-between text-xs text-white/60">
                <span>Live product preview</span>
                <span className="inline-flex items-center gap-1.5 text-[#10B981]">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                  Interactive
                </span>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/8 p-4">
                  <div className="text-[11px] text-white/60">Demo Spendable</div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-[#FFDD00]">
                    142.50
                  </div>
                  <div className="text-xs text-white/75">USDC on Solana</div>
                </div>
                <div className="rounded-2xl bg-white/8 p-4">
                  <div className="text-[11px] text-white/60">Thai QR Flow</div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums">
                    ฿480.00
                  </div>
                  <div className="text-xs text-white/75">0 SOL gas option</div>
                </div>
              </div>
              <div className="mt-4 overflow-hidden rounded-2xl border border-white/10">
                <img
                  src="/screenshots/04-review-confirm.png"
                  alt="BahtFlow Review and Confirm screen"
                  className="w-full h-56 object-cover object-top"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 3-Column Bento Product Showcase */}
        <section className="py-16 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#6B7280]">
                Product Architecture
              </p>
              <h2 className="mt-1 text-2xl sm:text-4xl font-semibold tracking-[-0.025em]">
                Clarity before you tap Pay
              </h2>
            </div>
            <p className="max-w-md text-sm text-[#4B5563]">
              Market valuations are powered by CoinGecko and clearly separated
              from checkout quotes and simulated receipts.
            </p>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            {pillars.map((pillar) => (
              <article
                key={pillar.index}
                className="rounded-[28px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-black/6 flex flex-col justify-between gap-6"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold tabular-nums text-[#6B7280]">
                      {pillar.index}
                    </span>
                    <span className="rounded-full bg-[#FAF9F2] px-2.5 py-1 text-[11px] font-medium text-[#111111]">
                      {pillar.caption}
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold tracking-[-0.015em]">
                    {pillar.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#4B5563]">
                    {pillar.detail}
                  </p>
                </div>
                <div className="overflow-hidden rounded-2xl bg-[#FAF9F2] border border-black/6">
                  <img
                    src={pillar.img}
                    alt={pillar.caption}
                    className="w-full h-auto block"
                  />
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Interactive Dark Studio */}
        <section id="studio" className="scroll-mt-20 py-4">
          <LandingInteractiveDemo theme="dark" />
        </section>

        {/* Pipeline */}
        <section className="py-16 space-y-6">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-[#6B7280]">
            <Layers className="h-3.5 w-3.5" />
            <span>Under the hood, without the jargon</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {pipeline.map((item, idx) => (
              <div
                key={item.name}
                className="rounded-[24px] bg-white p-5 border border-black/6 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-[#6B7280]">
                    <span className="font-semibold text-[#111111]">
                      0{idx + 1}
                    </span>
                    <span>{item.role}</span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold">{item.name}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#4B5563]">
                    {item.desc}
                  </p>
                </div>
                <div className="h-1 w-10 rounded-full bg-[#FFDD00]" />
              </div>
            ))}
          </div>
        </section>

        <AvailabilitySection variant="card" />

        {/* Bottom CTA */}
        <section className="mt-12 flex flex-wrap items-center justify-between gap-6 border-t border-black/10 pt-10">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold tracking-[-0.02em]">
              Ready to try BahtFlow?
            </h2>
            <p className="text-sm text-[#4B5563]">
              No wallet connection or real money required in /preview.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/preview"
              className="inline-flex items-center gap-2 rounded-full bg-[#FFDD00] px-6 py-3 text-sm font-semibold text-[#111111] transition-transform duration-150 ease-out active:scale-[0.96]"
            >
              <QrCode className="h-4 w-4" />
              Open Interactive Demo
            </Link>
            <Link
              href="/app"
              className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-6 py-3 text-sm font-semibold text-white transition-transform duration-150 ease-out active:scale-[0.96]"
            >
              <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
              Open App
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
