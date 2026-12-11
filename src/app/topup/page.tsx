import Link from "next/link";
import { ArrowLeft, CreditCard } from "lucide-react";
import { TopUpPlayground } from "@/components/TopUpPlayground";

export default function TopUpPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/app"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-300 hover:text-teal-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to BahtFlow Scan &amp; Pay
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <CreditCard className="h-6 w-6 text-teal-400" />
            Card Top-Up Lab (Sandbox &amp; Live Quotes)
          </h1>
          <p className="text-xs text-slate-400">
            Isolated provider-agnostic <code className="text-slate-300">OnRampAdapter</code>{" "}
            playground comparing Coinbase Onramp, Ramp Network, and Mercuryo for non-custodial USDC
            wallet top-ups.
          </p>
        </div>
      </div>

      <TopUpPlayground />
    </main>
  );
}
