# BahtFlow Design System (`Concept D2 · Design B`)

This document captures the approved **Design B** visual language for BahtFlow so every screen feels like one cohesive, consumer-friendly Thai PromptPay payment app rather than a technical crypto wallet.

---

## 1. Color Identity (CI)

| Role | Token / Hex | Usage |
| :--- | :--- | :--- |
| **Warm Cream (Canvas)** | `#FAF9F2` | Primary app background, inner icon wells, collapsed detail inset boxes |
| **Signature Yellow (Primary Action & Accent)** | `#FFDD00` | Dominant brand accent: primary wallet card (`activeWalletIdx % 2 === 0`, including disconnected state), primary CTAs (`Pay`, `Convert & Pay`, `Create wallet with email`, `Done`), `Scan & Pay` dock button, active highlights |
| **Ink Black (Primary Text & Contrast Surface)** | `#111111` / `#141414` | Supporting contrast & hierarchy: primary typography, secondary stacked wallet card (`#141414`), floating bottom nav pill (`#111111`), `+ Add wallet` pill |
| **Pure White (Elevated Surface)** | `#FFFFFF` | Quick Actions container, Activity list, Review & Receipt cards, header icon buttons |
| **Muted Gray (Secondary Text)** | `#6B7280` | Subtitles, timestamps, field labels, secondary links (`View All`) |
| **Semantic Success / Ready** | `#10B981` | Connected wallet dot, PromptPay ready status dot, settled receipt badge (never used when disconnected) |
| **Neutral Muted Dot** | `rgba(255,255,255,0.35)` | Disconnected wallet state (`Connect a wallet`) |

---

## 2. Typography

- **Primary Font Stack:** `Poppins` (`400`, `500`, `600`, `700`) with `Noto Sans Thai` (`400`, `500`, `600`, `700`) fallback, loaded via `next/font/google` in `src/app/layout.tsx`.
- **Anti-aliasing:** Set once on `<body>` (`antialiased`).
- **Numeric Discipline:** All balances, THB amounts, FX rates, fees, and countdowns use `tabular-nums` (`font-variant-numeric: tabular-nums`).
- **Weight Restraint:** Avoid `font-extrabold` (`800`) and `font-bold` (`700`) overuse. Poppins carries strong visual weight at `500` and `600`:
  - **Screen / Hero Greeting (`h1`):** `26px`, `font-semibold` (`600`), `leading-[1.15]`, `tracking-[-0.02em]`
  - **Hero Balance / Receipt Amount:** `33px`–`40px`, `font-semibold` (`600`), `leading-[1.1]`, `tracking-[-0.02em]`, `tabular-nums`
  - **Section Headings (`h2`):** `15px`, `font-medium` (`500`), `tracking-[-0.01em]`
  - **List Titles & Primary Row Values:** `14px`, `font-medium` (`500`)
  - **Quick Action Labels & Nav Pills:** `12px`, `font-normal` (`400`) on action labels, `font-medium` (`500`) on nav pills
  - **Metadata / Timestamps / Card Sublabels:** `11px`–`13px`, `font-normal` (`400`), `#6B7280`

---

## 3. Card Geometry, Elevation & Spacing

- **Mobile Shell & Safe Spacing:**
  - Page horizontal padding: `px-5` (`20px`).
  - Vertical rhythm between major blocks: `space-y-4` (`16px`).
  - Bottom clearance above floating dock: `pb-24` (`96px`).
- **Surface Radii:**
  - Hero wallet card: `26px` outer corner radius.
  - Quick Actions container: `rounded-[26px]`.
  - List / Review / Receipt / Modal cards: `rounded-[28px]`.
  - Inset detail boxes inside cards: `rounded-2xl` (`16px`) so outer radius ≈ inner radius + padding.
  - All primary buttons and floating nav: `rounded-full`.
- **Elevation vs. Borders:**
  - Use soft layered shadows (`shadow-[0_4px_20px_rgba(0,0,0,0.035)]`) with `border border-transparent` (for forced-colors accessibility) instead of heavy visible borders.
  - Use `divide-y divide-black/6` for list rows inside white cards.
- **Concave Cutout Wallet Card (`WalletHeroCard`):**
  - Rendered via `ResizeObserver`-measured SVG `<path>` (`R = 26`, cutout `nw = 144`, `nh = 48`, concave fillet `r = 18`, `min-h-[162px]`, `drop-shadow(0 16px 30px rgba(0,0,0,0.13))`).
  - `+ Add wallet` pill (`h-[40px] w-[134px] rounded-full bg-[#111111] text-white`) sits flush inside the concave cutout.
  - **Multi-Wallet & Disconnected Rule:** Render the primary wallet card in `#FFDD00` yellow even when no wallet is connected, and display accurate disconnected copy (`No wallet connected`, `Connect a wallet to pay`, neutral muted dot) rather than `"PromptPay ready"`. Render the peeking back card (`h-11 -mb-3.5 rounded-t-[26px]`) **only** when 2 or more real connected wallets exist. Never render fake placeholder cards.

---

## 4. Consumer Product Purity, Onboarding & Third-Party Theming

- **One Official Consumer Application:** `Concept D2` at `/` is the sole public consumer interface. Prototype concept switchers and developer controls (`Mainnet`/`Devnet`/`Demo`, kill-switch labels) must never appear on public consumer screens (preserve legacy concepts only in `NODE_ENV === "development"`).
- **Clear Onboarding Hierarchy (`Add wallet`):**
  1. **Connect an existing wallet:** `Phantom`, `Solflare`
  2. `--- or ---`
  3. **Create wallet with email:** Primary `#FFDD00` CTA + `Already have an email wallet? Sign in` recovery link + concise Coinbase disclosure (`Secured by Coinbase · Email verification only`).
- **Third-Party SDK Consistency:** Theme `@coinbase/cdp-react` (`CDPReactProvider`) with BahtFlow's `#FFDD00` primary CTA and `#111111` text tokens instead of generic blue defaults.
- **No Unnecessary App Limits:** Let users enter any positive THB amount and use the provider's authoritative quote response as the source of truth. Clearly distinguish indicative rates (`1 USDC ≈ ฿XX.XX`) from locked settlement quotes, and handle stale/unavailable rates explicitly.

---

## 4. Iconography & Navigation

- **Icon Library:** `lucide-react` only, using `currentColor`, `stroke-[1.5]` for `400`-weight labels and `stroke-[1.75]` for `500`-weight controls.
- **3-Circle Top Bar:**
  - Left: Circular `Menu` button (`40px`, `#FFFFFF`).
  - Right: Circular `PromptPay status` indicator (`40px`, `#FFFFFF` with `#10B981` dot) + Circular `Account` avatar (`40px`, `#111111` with `#FFDD00` icon).
- **Floating Pill Bottom Navigation:**
  - Centered `#111111` pill (`rounded-full p-1.5 gap-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.28)]`).
  - Items (5 tabs/actions): `Home`, `Assets` (dedicated portfolio & CoinGecko tab), `Scan & Pay` (`#FFDD00` circle — **exclusively here**), `Activity`, `Account`. Active tab expands into a `#FFFFFF` pill with `#111111` icon + label.
- **Information Architecture (Approved Direction C):**
  - **Payment-First Home:** `Wallet Card` (tapping opens the `Your portfolio` bottom sheet with live holdings & `Open Assets tab` CTA), 2-column Quick Actions (`Add funds`, `Convert`), and `Recent Activity`. Never duplicate the asset list or market watchlists on Home.
  - **Dedicated Assets Tab (Direction C):** 2-column summary card (`Spendable balance` left + `Portfolio value` right), rounded segmented allocation bar, `All networks | Solana | Base | BNB Chain` filter pills, search input, uniform rounded network pills (`Solana`, `Base`, `BNB Chain`), inline unit market prices (`18.50 USDC · $1.00`), and CoinGecko Asset Details (24H/7D/30D/1Y chart, Market Cap, Market Rank, 24h Volume, 24h Low/High, About description).
  - `Add funds` consolidates multi-chain receiving (`Solana`, `Base`, `BNB Chain`) and Card top-up.
  - Collapsed `Review & Confirm` and `Receipt` cards surface consumer essentials first (Recipient, THB amount, Total USD, Funding source) and tuck FX/network/ATA/reference breakdowns behind an explicit disclosure toggle.

---

## 5. Motion & Interaction

- **Button Press Feedback:** `active:scale-[0.96]` over `150ms` `ease-out` with `[-webkit-tap-highlight-color:transparent]`.
- **Wallet Card Switch:** `300ms` `cubic-bezier(0.2, 0, 0, 1)` on `transform` and `opacity` only (`never transition-all`).
- **Reduced Motion:** All non-press travel/scale transitions include `motion-reduce:transition-none`.
- **Accessibility:** Every icon-only button has an explicit `aria-label` and `focus-visible:outline-2 focus-visible:outline-offset-2`.
