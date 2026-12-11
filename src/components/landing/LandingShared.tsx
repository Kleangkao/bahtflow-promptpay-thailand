"use client";

import Link from "next/link";
import { ArrowUpRight, CheckCircle2, ExternalLink, ShieldCheck, Sparkles } from "lucide-react";

export function BahtFlowWordmark({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <img
        src="/icon.svg"
        alt="BahtFlow"
        className="h-8 w-8 rounded-[10px] shadow-sm"
      />
      <span
        className={`text-lg font-semibold tracking-[-0.02em] ${
          dark ? "text-white" : "text-[#111111]"
        }`}
      >
        BahtFlow
      </span>
    </span>
  );
}

export function CoinGeckoAttributionPill({ dark = false }: { dark?: boolean }) {
  return (
    <a
      href="https://www.coingecko.com/"
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-transform duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 ${
        dark
          ? "bg-white/10 text-white/90 hover:bg-white/15 focus-visible:outline-white"
          : "bg-[#111111]/6 text-[#111111] hover:bg-[#111111]/10 focus-visible:outline-[#111111]"
      }`}
    >
      <span className="inline-block h-2 w-2 rounded-full bg-[#10B981]" />
      <span>Powered by CoinGecko API</span>
      <ExternalLink className="h-3 w-3 opacity-70" />
    </a>
  );
}

export function LandingPreviewBar({
  active,
}: {
  active: "hub" | "a" | "b" | "c" | "d";
}) {
  const items = [
    { id: "hub" as const, label: "Compare", href: "/landing-preview" },
    { id: "a" as const, label: "A · Thailand", href: "/landing-preview/a" },
    { id: "b" as const, label: "B · Fintech", href: "/landing-preview/b" },
    { id: "c" as const, label: "C · Story", href: "/landing-preview/c" },
    { id: "d" as const, label: "D · Immersive 3D", href: "/landing-preview/d" },
  ];

  return (
    <div className="sticky top-0 z-50 border-b border-black/8 bg-[#111111] px-4 py-2 text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-white/75">
          <Sparkles className="h-3.5 w-3.5 text-[#FFDD00]" />
          <span className="font-medium text-white">Landing Preview</span>
          <span className="hidden sm:inline text-white/50">
            Isolated from root route
          </span>
        </div>
        <nav
          aria-label="Landing direction switcher"
          className="flex flex-wrap items-center gap-1.5"
        >
          {items.map((item) => {
            const isActive = item.id === active;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={`rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap transition-transform duration-150 ease-out active:scale-[0.96] ${
                  isActive
                    ? "bg-[#FFDD00] text-[#111111]"
                    : "bg-white/10 text-white/85 hover:bg-white/18"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          <Link
            href="/preview"
            className="ml-1 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-medium text-[#111111] whitespace-nowrap transition-transform duration-150 ease-out active:scale-[0.96]"
          >
            App Demo
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </nav>
      </div>
    </div>
  );
}

export function AvailabilitySection({
  variant = "light",
}: {
  variant?: "light" | "card";
}) {
  const rows = [
    {
      title: "Interactive Demo (/preview)",
      badge: "Live Now",
      badgeClass: "bg-[#10B981]/15 text-[#047857]",
      detail:
        "Open to everyone with live CoinGecko market data, real PromptPay QR decoding, and simulated checkout & receipts.",
    },
    {
      title: "Solana Devnet Mode",
      badge: "Verified",
      badgeClass: "bg-[#FFDD00]/35 text-[#111111]",
      detail:
        "Verified SPL USDC and Candide Kora 0-SOL transaction signing against Gaian Sandbox. Testnet only, no real Thai Baht sent.",
    },
    {
      title: "Production Mainnet (/app)",
      badge: "Disabled",
      badgeClass: "bg-[#111111]/8 text-[#4B5563]",
      detail:
        "Production payouts remain disabled by default in this public build. Base and BNB Chain execution remain gated.",
    },
  ];

  return (
    <section
      className={
        variant === "card"
          ? "rounded-[28px] bg-white p-6 sm:p-8 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-transparent"
          : ""
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#6B7280]">
            Transparency
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-[#111111]">
            What works today
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF9F2] px-3.5 py-1.5 text-xs font-medium text-[#111111] border border-black/8">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
          No real funds required to explore
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {rows.map((row) => (
          <div
            key={row.title}
            className="rounded-[24px] bg-[#FAF9F2] p-5 border border-black/6 flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${row.badgeClass}`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {row.badge}
                </span>
              </div>
              <h3 className="mt-3 text-base font-semibold text-[#111111]">
                {row.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#4B5563]">
                {row.detail}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
