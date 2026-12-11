import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Coffee, Layers, Sparkles } from "lucide-react";
import { BahtFlowWordmark, LandingPreviewBar } from "@/components/landing/LandingShared";

export const metadata: Metadata = {
  title: "BahtFlow — Landing Page Creative Directions",
  description:
    "Compare three isolated BahtFlow landing page concepts before replacing the root route.",
};

export default function LandingPreviewHub() {
  const directions = [
    {
      id: "A",
      name: "Everyday Thailand",
      href: "/landing-preview/a",
      icon: Coffee,
      tone: "Playful, lifestyle-driven, Thailand-first",
      inspiredBy: "Cash App cultural warmth + Wise clarity",
      highlights: [
        "Morning coffee (฿95) & Pad Kra Pao lunch (฿480) framing",
        "4-step calm visual journey using real app screens",
        "Light-theme interactive payment simulator",
      ],
      previewImg: "/screenshots/01-home-wallet.png",
    },
    {
      id: "B",
      name: "Premium Consumer Fintech",
      href: "/landing-preview/b",
      icon: Layers,
      tone: "Editorial typography, macro UI precision",
      inspiredBy: "Revolut + Nothing + Wise",
      highlights: [
        "High-contrast editorial hero with live demo snapshot",
        "3-column macro UI bento + dark interactive quote studio",
        "Clean 4-stage Smart Funding → DFlow → Kora pipeline",
      ],
      previewImg: "/screenshots/03-sol-chart-coingecko.png",
    },
    {
      id: "C",
      name: "Interactive Product Story",
      href: "/landing-preview/c",
      icon: Sparkles,
      tone: "Scroll-driven storytelling + sticky phone stage",
      inspiredBy: "BahtFlow V8 product film brought to the web",
      highlights: [
        "5 narrative chapters that morph the sticky product screen",
        "QR-to-Baht hero bridge + reduced-motion safe transitions",
        "Full simulated checkout & receipt climax",
      ],
      previewImg: "/screenshots/04-review-confirm.png",
    },
    {
      id: "D",
      name: "Immersive 3D & WebGL",
      href: "/landing-preview/d",
      icon: Sparkles,
      tone: "WebGL particle bridge, 3D tilt card, GSAP ScrollTrigger",
      inspiredBy: "Three.js + GSAP ScrollTrigger + Spatial Rails",
      highlights: [
        "Live Three.js WebGL particle liquidity bridge + interactive 3D card",
        "Velocity marquee, clip-path reveal & 5-beat 3D sticky phone stage",
        "Animated spatial routing rail + live CoinGecko checkout sandbox",
      ],
      previewImg: "/screenshots/05-simulated-receipt.png",
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F2] text-[#111111]">
      <LandingPreviewBar active="hub" />

      <main className="mx-auto max-w-6xl space-y-10 px-5 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-3">
            <BahtFlowWordmark />
            <h1 className="text-3xl sm:text-5xl font-semibold tracking-[-0.03em]">
              Choose your landing page direction
            </h1>
            <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-[#4B5563]">
              All four previews reuse BahtFlow’s approved Direction C design
              system (<code className="text-xs">#FAF9F2</code>,{" "}
              <code className="text-xs">#FFDD00</code>,{" "}
              <code className="text-xs">#111111</code>), live CoinGecko market
              valuations, and the existing{" "}
              <code className="text-xs">deriveRouteExecutionSummary</code> demo
              logic. The root route (<code className="text-xs">/</code>) remains
              untouched until you approve a direction.
            </p>
          </div>
          <Link
            href="/preview"
            className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-5 py-3 text-xs font-semibold text-white"
          >
            Current App Demo (/preview)
            <ArrowRight className="h-3.5 w-3.5 text-[#FFDD00]" />
          </Link>
        </div>

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {directions.map((dir) => {
            const Icon = dir.icon;
            return (
              <div
                key={dir.id}
                className="rounded-[28px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.035)] border border-black/6 flex flex-col justify-between gap-6"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFDD00] px-3 py-1 text-xs font-semibold">
                      <Icon className="h-3.5 w-3.5" />
                      Direction {dir.id}
                    </span>
                    <span className="text-[11px] font-medium text-[#6B7280]">
                      {dir.inspiredBy}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-xl font-semibold tracking-[-0.02em]">
                      {dir.name}
                    </h2>
                    <p className="mt-1 text-xs text-[#6B7280]">{dir.tone}</p>
                  </div>

                  <ul className="space-y-2 text-xs leading-relaxed text-[#374151]">
                    {dir.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#111111]" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-4">
                  <div className="overflow-hidden rounded-2xl border border-black/8 bg-[#FAF9F2]">
                    <img
                      src={dir.previewImg}
                      alt={`Direction ${dir.id} preview`}
                      className="h-48 w-full object-cover object-top"
                    />
                  </div>
                  <Link
                    href={dir.href}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#111111] px-5 py-3 text-sm font-semibold text-white transition-transform duration-150 ease-out active:scale-[0.96]"
                  >
                    Preview Direction {dir.id}
                    <ArrowRight className="h-4 w-4 text-[#FFDD00]" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
