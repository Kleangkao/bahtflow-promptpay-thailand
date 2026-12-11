import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, QrCode, Sparkles } from "lucide-react";
import { DirectionCStoryClient } from "@/components/landing/DirectionCStoryClient";
import { LandingInteractiveDemo } from "@/components/landing/LandingInteractiveDemo";
import {
  AvailabilitySection,
  BahtFlowWordmark,
  LandingPreviewBar,
} from "@/components/landing/LandingShared";

export const metadata: Metadata = {
  title: "BahtFlow — Direction C · Interactive Product Story",
  description:
    "Make crypto useful beyond the wallet. Scroll through the BahtFlow PromptPay payment story and test a live simulated checkout.",
};

export default function LandingDirectionC() {
  return (
    <div className="min-h-screen bg-[#FAF9F2] text-[#111111]">
      <LandingPreviewBar active="c" />

      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <BahtFlowWordmark />
        <div className="flex items-center gap-2.5">
          <Link
            href="#interactive-sandbox"
            className="hidden sm:inline-flex items-center rounded-full px-4 py-2 text-sm font-medium text-[#111111] hover:bg-black/5"
          >
            Interactive Sandbox
          </Link>
          <Link
            href="/preview"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-sm font-semibold text-white transition-transform duration-150 ease-out active:scale-[0.96]"
          >
            Try /preview
            <ArrowRight className="h-4 w-4 text-[#FFDD00]" />
          </Link>
        </div>
      </header>

      {/* Narrative Hero */}
      <section className="mx-auto max-w-6xl px-5 pb-12 pt-8 sm:pt-14">
        <div className="rounded-[34px] bg-[#FFDD00] p-7 sm:p-12 shadow-[0_16px_48px_rgba(0,0,0,0.06)]">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-3.5 py-1 text-xs font-medium text-[#FFDD00]">
                <Sparkles className="h-3.5 w-3.5" />
                BahtFlow · Interactive Product Story
              </span>
              <h1 className="text-4xl font-semibold leading-[1.06] tracking-[-0.03em] sm:text-6xl">
                Make crypto useful beyond the wallet.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-[#111111]/85 sm:text-lg">
                Crypto in, Thai Baht out. Follow the five-step story of how
                BahtFlow turns your existing crypto into everyday Thai PromptPay
                spending power.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/preview"
                  className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-6 py-3.5 text-sm font-semibold text-white shadow-lg transition-transform duration-150 ease-out active:scale-[0.96]"
                >
                  <QrCode className="h-4 w-4 text-[#FFDD00]" />
                  Open Full App Demo
                </Link>
                <Link
                  href="#interactive-sandbox"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-semibold text-[#111111] transition-transform duration-150 ease-out active:scale-[0.96]"
                >
                  Try Quick Simulator
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {/* Morphing QR-to-Baht Bridge Card */}
            <div className="lg:col-span-5">
              <div className="rounded-[28px] bg-white p-6 shadow-[0_20px_50px_rgba(0,0,0,0.12)] space-y-4">
                <div className="flex items-center justify-between text-xs text-[#6B7280]">
                  <span>PromptPay Bridge</span>
                  <span className="rounded-full bg-[#10B981]/15 px-2.5 py-0.5 font-medium text-[#047857]">
                    Demo Ready
                  </span>
                </div>
                <div className="grid grid-cols-3 items-center gap-2 rounded-2xl bg-[#FAF9F2] p-4 text-center">
                  <div>
                    <div className="text-[11px] text-[#6B7280]">You hold</div>
                    <div className="mt-1 text-base font-semibold tabular-nums">
                      USDC / SOL
                    </div>
                  </div>
                  <div className="flex justify-center">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#FFDD00] text-[#111111]">
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#6B7280]">Merchant sees</div>
                    <div className="mt-1 text-base font-semibold tabular-nums">
                      ฿480.00
                    </div>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-[#4B5563]">
                  Scroll down to watch how each screen connects, or jump straight
                  into the live simulated checkout below.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Scroll-Triggered Story Chapters */}
      <DirectionCStoryClient />

      {/* Interactive Sandbox Climax */}
      <section
        id="interactive-sandbox"
        className="mx-auto max-w-6xl scroll-mt-20 px-5 py-10"
      >
        <LandingInteractiveDemo theme="light" />
      </section>

      {/* Availability & Footer */}
      <div className="mx-auto max-w-6xl space-y-12 px-5 pb-24 pt-6">
        <AvailabilitySection variant="card" />

        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-black/10 pt-8">
          <BahtFlowWordmark />
          <div className="flex flex-wrap gap-3">
            <Link
              href="/preview"
              className="inline-flex items-center gap-2 rounded-full bg-[#FFDD00] px-5 py-2.5 text-sm font-semibold text-[#111111]"
            >
              Launch /preview
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/app"
              className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-5 py-2.5 text-sm font-semibold text-white"
            >
              Open /app
            </Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
