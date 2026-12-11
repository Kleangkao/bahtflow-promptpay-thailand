import Link from "next/link";
import {
  ArrowRight,
  Coffee,
  QrCode,
  ShieldCheck,
  Sparkles,
  Utensils,
  Wallet,
  Zap,
} from "lucide-react";
import { LandingInteractiveDemo } from "./LandingInteractiveDemo";
import {
  AvailabilitySection,
  BahtFlowWordmark,
  CoinGeckoAttributionPill,
} from "./LandingShared";

const JOURNEY_STEPS = [
  {
    step: "01",
    title: "Start with email or a Solana wallet",
    copy: "Sign in with email via Coinbase or connect Phantom or Seeker. No messy seed-phrase hoops before your morning coffee.",
    img: "/screenshots/01-home-wallet.png",
    alt: "BahtFlow Home wallet screen",
  },
  {
    step: "02",
    title: "Know what your crypto buys in Baht",
    copy: "Live CoinGecko valuations translate SOL and USDC into USD and Thai Baht before you scan.",
    img: "/screenshots/02-assets-coingecko.png",
    alt: "BahtFlow Assets screen with CoinGecko valuations",
  },
  {
    step: "03",
    title: "Scan any supported PromptPay QR",
    copy: "See the exact Baht amount, your funding route, and zero-SOL gas option in one clean review card.",
    img: "/screenshots/04-review-confirm.png",
    alt: "BahtFlow PromptPay review and confirm screen",
  },
  {
    step: "04",
    title: "Confirm and walk away with a receipt",
    copy: "Get a clear Thai-style payment receipt and watch your balance and activity update right away.",
    img: "/screenshots/05-simulated-receipt.png",
    alt: "BahtFlow simulated payment receipt screen",
  },
];

export function DirectionAView() {
  return (
    <div className="min-h-screen bg-[#FAF9F2] text-[#111111]">
      {/* Header */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link href="/" aria-label="BahtFlow Home">
          <BahtFlowWordmark />
        </Link>
        <div className="flex items-center gap-2 sm:gap-2.5">
          <Link
            href="#try-it"
            className="hidden sm:inline-flex items-center rounded-full px-4 py-2 text-sm font-medium text-[#111111] hover:bg-black/5"
          >
            Try simulator
          </Link>
          <Link
            href="/app"
            className="inline-flex items-center rounded-full px-3.5 py-2 text-sm font-medium text-[#111111] hover:bg-black/5"
          >
            Open App
          </Link>
          <Link
            href="/preview"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-4 py-2 text-sm font-semibold text-[#111111] shadow-sm transition-transform duration-150 ease-out active:scale-[0.96]"
          >
            Interactive Demo
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-20 px-5 pb-24 pt-6 sm:pt-10">
        {/* Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#FFDD00]/45 px-3.5 py-1.5 text-xs font-medium text-[#111111]">
              <span>🇹🇭</span>
              <span>Built for everyday life in Thailand</span>
            </div>

            <h1 className="text-4xl font-semibold leading-[1.08] tracking-[-0.03em] sm:text-6xl">
              Crypto in.
              <br />
              <span className="inline-block rounded-2xl bg-[#FFDD00] px-3 py-1 mt-1">
                Thai Baht out.
              </span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[#4B5563] sm:text-lg">
              Your local café in Bangkok takes PromptPay, not Solana. BahtFlow
              connects the crypto you already hold to the QR codes Thailand
              already uses every day.
            </p>

            {/* Everyday moment pills */}
            <div className="flex flex-wrap gap-2.5 pt-1">
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium shadow-[0_4px_16px_rgba(0,0,0,0.04)]">
                <Coffee className="h-3.5 w-3.5 text-[#111111]" />
                Morning iced latte · ฿95
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium shadow-[0_4px_16px_rgba(0,0,0,0.04)]">
                <Utensils className="h-3.5 w-3.5 text-[#111111]" />
                Pad Kra Pao lunch · ฿480
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium shadow-[0_4px_16px_rgba(0,0,0,0.04)]">
                <QrCode className="h-3.5 w-3.5 text-[#111111]" />
                PromptPay QR ready
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/preview"
                className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-6 py-3.5 text-sm font-semibold text-white shadow-lg transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                Try the Interactive Demo
                <ArrowRight className="h-4 w-4 text-[#FFDD00]" />
              </Link>
              <Link
                href="#try-it"
                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-medium text-[#111111] shadow-[0_4px_20px_rgba(0,0,0,0.04)] transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                Simulate a ฿480 payment
              </Link>
            </div>
          </div>

          {/* Right visual: Phone + floating Thai lifestyle card */}
          <div className="lg:col-span-5 relative flex justify-center">
            <div className="relative w-full max-w-[330px]">
              <div className="absolute -inset-4 rounded-[44px] bg-[#FFDD00]/45 blur-2xl -z-10" />
              <div className="overflow-hidden rounded-[38px] border-[6px] border-[#111111] bg-white shadow-[0_24px_60px_rgba(0,0,0,0.16)]">
                <img
                  src="/screenshots/01-home-wallet.png"
                  alt="BahtFlow app Home screen showing Thai Baht spending power"
                  className="w-full h-auto block"
                />
              </div>

              <div className="hidden sm:flex items-center gap-2.5 rounded-2xl bg-white px-4 py-3 shadow-[0_12px_30px_rgba(0,0,0,0.12)] absolute -left-10 bottom-20 border border-black/6">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFDD00]">
                  <QrCode className="h-4 w-4 text-[#111111]" />
                </div>
                <div>
                  <div className="text-xs font-semibold">Pad Kra Pao</div>
                  <div className="text-[11px] text-[#6B7280] tabular-nums">
                    ฿480.00 · PromptPay
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* The Problem & Vision */}
        <section className="rounded-[32px] bg-[#FFDD00] p-7 sm:p-12 shadow-[0_12px_36px_rgba(0,0,0,0.06)]">
          <div className="grid gap-8 lg:grid-cols-12 items-center">
            <div className="lg:col-span-7 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#111111]/70">
                Why BahtFlow exists
              </p>
              <h2 className="text-2xl sm:text-4xl font-semibold tracking-[-0.02em] leading-[1.15]">
                Owning crypto and spending it in Thailand shouldn’t feel like two different worlds.
              </h2>
              <p className="text-sm sm:text-base leading-relaxed text-[#111111]/85">
                Make crypto useful beyond the wallet. You shouldn’t have to
                open an exchange, cash out days ahead, or explain gas tokens
                just to pay for lunch at a neighborhood stall.
              </p>
            </div>
            <div className="lg:col-span-5 grid gap-3">
              <div className="rounded-2xl bg-white/90 p-4 backdrop-blur">
                <div className="text-xs font-semibold text-[#111111]">
                  CoinGecko Purchasing Power
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                  See your Solana holdings in real-time USD and Thai Baht so
                  you always know what you can spend before scanning.
                </p>
              </div>
              <div className="rounded-2xl bg-white/90 p-4 backdrop-blur">
                <div className="text-xs font-semibold text-[#111111]">
                  Zero-SOL Gas Friction
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                  Smart Funding picks your best route, DFlow swaps when needed,
                  and Candide Kora covers supported Solana gas in USDC.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Demo */}
        <section id="try-it" className="scroll-mt-20">
          <LandingInteractiveDemo theme="light" />
        </section>

        {/* 4-Step Visual Journey */}
        <section className="space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#6B7280]">
                The Experience
              </p>
              <h2 className="mt-1 text-2xl sm:text-4xl font-semibold tracking-[-0.02em]">
                Four calm steps from wallet to receipt
              </h2>
            </div>
            <CoinGeckoAttributionPill />
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {JOURNEY_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-[28px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.035)] flex flex-col justify-between gap-5"
              >
                <div>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FFDD00] text-xs font-semibold">
                    {item.step}
                  </span>
                  <h3 className="mt-3 text-base font-semibold leading-snug">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
                    {item.copy}
                  </p>
                </div>
                <div className="overflow-hidden rounded-[22px] border border-black/8 bg-[#FAF9F2]">
                  <img
                    src={item.img}
                    alt={item.alt}
                    className="w-full h-auto block"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Behind the scenes */}
        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-[26px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.035)]">
            <Wallet className="h-5 w-5 text-[#111111]" />
            <h3 className="mt-3 text-base font-semibold">Smart Funding</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#6B7280]">
              Checks your spendable USDC first and selects a supported route
              without making you do math at the counter.
            </p>
          </div>
          <div className="rounded-[26px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.035)]">
            <Sparkles className="h-5 w-5 text-[#111111]" />
            <h3 className="mt-3 text-base font-semibold">DFlow Conversion</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#6B7280]">
              Holding SOL instead of USDC? DFlow converts supported Solana
              tokens only when your spendable balance is short.
            </p>
          </div>
          <div className="rounded-[26px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.035)]">
            <Zap className="h-5 w-5 text-[#111111]" />
            <h3 className="mt-3 text-base font-semibold">Candide Kora 0-SOL Gas</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#6B7280]">
              Supported Solana routes cover network fees in USDC so you never
              get stuck at checkout without native SOL.
            </p>
          </div>
        </section>

        <AvailabilitySection variant="card" />

        {/* Footer CTA */}
        <footer className="rounded-[32px] bg-[#111111] px-6 py-10 text-white sm:px-10">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="space-y-2">
              <BahtFlowWordmark dark />
              <p className="text-sm text-white/70">
                Crypto in, Thai Baht out. Try the interactive demo with zero
                real funds.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/preview"
                className="inline-flex items-center gap-2 rounded-full bg-[#FFDD00] px-6 py-3 text-sm font-semibold text-[#111111] transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                Launch Interactive Demo
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/app"
                className="inline-flex items-center gap-2 rounded-full bg-white/12 px-5 py-3 text-sm font-medium text-white hover:bg-white/18"
              >
                <ShieldCheck className="h-4 w-4 text-[#10B981]" />
                Open App
              </Link>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
