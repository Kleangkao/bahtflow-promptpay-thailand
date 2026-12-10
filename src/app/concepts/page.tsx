import Link from "next/link";
import { redirect } from "next/navigation";

const CONCEPTS = [
  {
    href: "/concepts/d",
    tag: "Concept D · Recommended",
    title: "Hybrid PromptPay Flow",
    inspiration: "A (Foundation) + C (Scan) + B (Amount Fallback)",
    desc: "Balance-first Home with prominent Scan & Pay, instant QR scanner, Concept B numpad only when amount is missing, trustworthy Review, Processing lock, and final Receipt.",
  },
  {
    href: "/concepts/a",
    tag: "Concept A",
    title: "Premium Global Fintech",
    inspiration: "ARQ (DolarApp) + Morse (Sling Money)",
    desc: "Dark balance hero + overlapping light sheet, 4-tab native bar, live FX sparkline, and tabular transparency confirmation sheets.",
  },
  {
    href: "/concepts/b",
    tag: "Concept B",
    title: "Friendly & Expressive Finance",
    inspiration: "Cash App (Craig Dehner / Lirona) + Peanut",
    desc: "Numpad-first home canvas, floating pill dock, THB/USD currency swap, crisp bordered confirmation cards, and physical receipt slip.",
  },
  {
    href: "/concepts/c",
    tag: "Concept C",
    title: "Scan-First Everyday Pay",
    inspiration: "Moreta Pay",
    desc: "Opens straight into the QR viewfinder with Scan / My Code toggle, 1-handed bottom dock, and tactile Slide-to-Pay pill slider.",
  },
  {
    href: "/app",
    tag: "Baseline",
    title: "Previous /app Prototype",
    inspiration: "Copilot Money × Buy Me a Coffee",
    desc: "Preserved unchanged for side-by-side comparison.",
  },
];

export default function ConceptsHubPage() {
  if (process.env.NODE_ENV !== "development") {
    redirect("/");
  }
  return (
    <main className="min-h-[100dvh] bg-[#FAF9F2] px-5 py-8 text-[#111111]">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            BahtFlow UX Explorations
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight">
            Three Mobile-First App Concepts
          </h1>
          <p className="text-sm text-[#6B7280]">
            Same cream &amp; yellow palette — three distinct native layouts, navigation models, and
            payment interactions.
          </p>
        </div>

        <div className="space-y-3">
          {CONCEPTS.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="block rounded-3xl bg-white p-5 ring-1 ring-black/8 transition hover:ring-black/25 active:scale-[0.99]"
            >
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-[#FFDD00] px-2.5 py-0.5 text-[11px] font-bold">
                  {c.tag}
                </span>
                <span className="text-xs font-semibold text-[#6B7280]">{c.inspiration}</span>
              </div>
              <h2 className="mt-2.5 text-base font-bold">{c.title}</h2>
              <p className="mt-1 text-xs text-[#6B7280]">{c.desc}</p>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
