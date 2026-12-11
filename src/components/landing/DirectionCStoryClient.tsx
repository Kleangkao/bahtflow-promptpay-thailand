"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, QrCode, Sparkles } from "lucide-react";
import { CoinGeckoAttributionPill } from "./LandingShared";

interface Chapter {
  id: string;
  num: string;
  eyebrow: string;
  title: string;
  body: string;
  highlight: string;
  img: string;
  alt: string;
}

const CHAPTERS: Chapter[] = [
  {
    id: "gap",
    num: "01",
    eyebrow: "The Gap",
    title: "You hold crypto, but Thailand pays with PromptPay",
    body: "From street food stalls to neighborhood coffee shops, Thai merchants accept PromptPay QRs in seconds. Owning crypto shouldn't mean sitting on the sidelines at checkout.",
    highlight: "Crypto in, Thai Baht out",
    img: "/screenshots/01-home-wallet.png",
    alt: "BahtFlow Home wallet view",
  },
  {
    id: "coingecko",
    num: "02",
    eyebrow: "Spending Power",
    title: "Know what your crypto is worth in Baht before you scan",
    body: "Live market valuations and historical charts from CoinGecko turn token balances into familiar USD and THB spending power, clearly separated from checkout quotes.",
    highlight: "Live USD & THB valuations",
    img: "/screenshots/02-assets-coingecko.png",
    alt: "BahtFlow Assets view powered by CoinGecko",
  },
  {
    id: "checkout",
    num: "03",
    eyebrow: "Scan & Review",
    title: "Scan a PromptPay QR and see the exact cost upfront",
    body: "Load or scan a supported PromptPay QR, verify the Baht recipient amount, inspect your funding route, and confirm in one calm flow.",
    highlight: "฿480.00 reviewed cleanly",
    img: "/screenshots/04-review-confirm.png",
    alt: "BahtFlow PromptPay Review & Confirm screen",
  },
  {
    id: "routes",
    num: "04",
    eyebrow: "Behind the Scenes",
    title: "Smart Funding, DFlow, and 0-SOL gas via Candide Kora",
    body: "Smart Funding checks spendable USDC first. DFlow converts supported Solana tokens only when needed. Candide Kora lets supported routes pay Solana gas in USDC without holding SOL.",
    highlight: "No SOL required for gas",
    img: "/screenshots/05-simulated-receipt.png",
    alt: "BahtFlow simulated payment receipt",
  },
  {
    id: "after",
    num: "05",
    eyebrow: "Stateful Experience",
    title: "Your demo balance and Activity update immediately",
    body: "Every simulated payment updates your demo wallet balance and Activity feed in real time so you can inspect the full end-to-end journey.",
    highlight: "Full history & receipt",
    img: "/screenshots/06-home-after.png",
    alt: "BahtFlow Home after simulated payment",
  },
];

export function DirectionCStoryClient() {
  const [activeIdx, setActiveIdx] = useState(0);
  const refs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idxAttr = entry.target.getAttribute("data-chapter-idx");
            if (idxAttr !== null) {
              setActiveIdx(Number(idxAttr));
            }
          }
        }
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: 0.1 }
    );

    refs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  const current = CHAPTERS[activeIdx] ?? CHAPTERS[0];

  return (
    <section className="relative mx-auto max-w-6xl px-5 py-14">
      {/* Sticky Chapter Progress Pill */}
      <div className="mb-10 flex flex-wrap items-center justify-between gap-3 rounded-full bg-white px-4 py-2.5 shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {CHAPTERS.map((ch, idx) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => {
                setActiveIdx(idx);
                refs.current[idx]?.scrollIntoView({
                  behavior: "smooth",
                  block: "center",
                });
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors duration-150 ${
                idx === activeIdx
                  ? "bg-[#111111] text-white"
                  : "text-[#6B7280] hover:text-[#111111]"
              }`}
            >
              {ch.num} {ch.eyebrow}
            </button>
          ))}
        </div>
        <CoinGeckoAttributionPill />
      </div>

      <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
        {/* Left: Scrolling narrative chapters */}
        <div className="lg:col-span-6 space-y-8">
          {CHAPTERS.map((ch, idx) => {
            const isCurrent = idx === activeIdx;
            return (
              <div
                key={ch.id}
                ref={(el) => {
                  refs.current[idx] = el;
                }}
                data-chapter-idx={idx}
                onClick={() => setActiveIdx(idx)}
                className={`cursor-pointer rounded-[28px] p-6 sm:p-8 transition-all duration-300 motion-reduce:transition-none border ${
                  isCurrent
                    ? "bg-white shadow-[0_12px_36px_rgba(0,0,0,0.06)] border-[#FFDD00]"
                    : "bg-white/55 border-black/6 opacity-75 hover:opacity-100"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6B7280]">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#FFDD00] text-[#111111]">
                      {ch.num}
                    </span>
                    {ch.eyebrow}
                  </span>
                  <span className="rounded-full bg-[#FAF9F2] px-3 py-1 text-[11px] font-medium text-[#111111]">
                    {ch.highlight}
                  </span>
                </div>

                <h3 className="mt-4 text-xl sm:text-2xl font-semibold tracking-[-0.02em]">
                  {ch.title}
                </h3>
                <p className="mt-2.5 text-sm sm:text-base leading-relaxed text-[#4B5563]">
                  {ch.body}
                </p>

                {/* Mobile inline screenshot */}
                <div className="mt-5 overflow-hidden rounded-[22px] border border-black/8 lg:hidden">
                  <img src={ch.img} alt={ch.alt} className="w-full h-auto block" />
                </div>
              </div>
            );
          })}
        </div>

        {/* Right: Sticky Phone Stage (Desktop) */}
        <div className="hidden lg:block lg:col-span-6 lg:sticky lg:top-20">
          <div className="rounded-[34px] bg-[#111111] p-8 text-white shadow-[0_24px_60px_rgba(0,0,0,0.16)]">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2 text-xs text-white/75">
                <Sparkles className="h-3.5 w-3.5 text-[#FFDD00]" />
                <span>
                  Chapter {current.num} · {current.eyebrow}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-[#FFDD00]">
                <CheckCircle2 className="h-3 w-3" />
                {current.highlight}
              </span>
            </div>

            <div className="mx-auto max-w-[300px] overflow-hidden rounded-[34px] border-[5px] border-white/15 bg-white shadow-2xl">
              <img
                key={current.img}
                src={current.img}
                alt={current.alt}
                className="w-full h-auto block bf-fade-slide motion-reduce:animate-none"
              />
            </div>

            <div className="mt-6 flex items-center justify-between gap-4 border-t border-white/10 pt-5">
              <p className="text-xs text-white/70">{current.alt}</p>
              <Link
                href="/preview"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-4 py-2 text-xs font-semibold text-[#111111] shrink-0 transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                <QrCode className="h-3.5 w-3.5" />
                Open /preview
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
