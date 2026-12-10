---
name: bahtflow-design
description: Design and build BahtFlow consumer payment UI using the approved Design B system (Poppins + Noto Sans Thai, #FFDD00/#FAF9F2/#111111 CI, concave cutout wallet cards, and Jakub's design-engineering standards).
---

# BahtFlow Design Skill

Use this skill whenever creating, extending, or reviewing UI screens for BahtFlow (`Concept D2` and future consumer flows). Read `DESIGN.md` at the repository root for exact token values.

## Core Design Principles

1. **One Consumer Payment App, Zero Prototype Chrome:**
   - `Concept D2` (`/`) is the single official consumer interface. Never expose concept switchers, `Mainnet`/`Devnet`/`Demo` toggles, or server `kill-switch` jargon in public screens.
   - Lead with THB recipient amounts, merchant names, and total USDC cost.
   - Keep blockchain mechanics (SOL fees, ATA creation, quote locks, mint addresses, token routing) behind explicit disclosure toggles (`View payment breakdown`, `Transaction details`).
   - Distinguish **Spendable balance (USDC)** from **Other assets (auto-convert ready)** cleanly, and label indicative FX (`1 USDC ≈ ฿XX.XX`) separately from locked payment quotes.

2. **Yellow-Led Visual Identity & Third-Party Consistency:**
   - `#FFDD00` is the dominant brand accent (including the primary wallet card even when disconnected); `#111111` supports contrast and hierarchy.
   - Never show `"PromptPay ready"` or `#10B981` green dots when no wallet is connected; use `"No wallet connected"` and `"Connect a wallet to pay"`.
   - Theme third-party SDKs (such as `@coinbase/cdp-react`) to match `#FFDD00` / `#111111` / `#FAF9F2`.
   - **Dynamic Wallet Discovery & Official Brand Logos:** Discover compatible Solana wallets dynamically via Solana Wallet Standard + Solana Mobile (`Seeker Connect` and Android-only `Mobile Wallet Adapter`), deduplicating adapters and validating `solana:signTransaction` + `solana:signMessage` capabilities. Render official Wallet Standard icons (`wallet.icon`) or authentic vector brand marks inside consistent `36×36px` `rounded-[12px]` containers, keeping `Coinbase Email` visually distinct from external `Coinbase Wallet`.
   - **Responsive Wallet Rows:** Keep short action labels (`Sign out`, `Connect`, `Switch`, `Active`) on a single line (`whitespace-nowrap shrink-0`) alongside `min-w-0 flex-1` truncated wallet names and addresses.
   - In `Add wallet`, separate **Available wallets** / **Mobile & Hardware** from **Create wallet with email** (`#FFDD00` primary button) and **Already have an email wallet? Sign in** (recovery).
   - Never add arbitrary app-level minimum payment blocks; let users enter their amount and rely on the authoritative provider quote.

2. **Typography (`Poppins` + `Noto Sans Thai`):**
   - Never add `font-extrabold` (`800`) or overuse `font-bold` (`700`).
   - Use `600` (`font-semibold`) for screen titles and hero balances, `500` (`font-medium`) for section headers, merchant rows, and amounts, and `400` (`font-normal`) for subtitles, timestamps, and quick-action labels.
   - Apply `tabular-nums` on every currency figure, rate, fee, and timer.

3. **Surface & Card Discipline (`better-ui` + `better-layout`):**
   - Canvas is Warm Cream (`#FAF9F2`). Cards are Pure White (`#FFFFFF`) with `rounded-[26px]`–`rounded-[28px]`, soft elevation (`shadow-[0_4px_20px_rgba(0,0,0,0.035)]`), and `border border-transparent`.
   - Group with spacing (`16px` between cards, `8px`–`12px` inside cards) and hairline `divide-black/6` rather than extra boxes or borders.
   - Never fabricate stacked wallet cards: show 1 card when 1 wallet is connected, and stacked `26px`-curved cards only when 2+ real wallets exist.
   - Preserve the SVG-measured concave bottom-right cutout (`nw = 144`, `nh = 48`, `r = 18`) for `+ Add wallet`.

4. **Non-Duplicated Payment-First Navigation (Approved Direction C):**
   - `Home` stays strictly payment-first (`Wallet Card`, `Add funds`, `Convert`, `Recent Activity`)—never duplicate the asset list or add market watchlists on `Home`.
   - Tapping the Home `Wallet Card` opens the `Your portfolio` bottom sheet (total USD/THB, Spendable pill, top held tokens, and `Open Assets tab` CTA).
   - `Assets` is a dedicated tab in the floating `#111111` bottom navigation bar (`Home | Assets | Scan & Pay | Activity | Account`).
   - `Scan & Pay` belongs **exclusively** in the floating `#111111` bottom navigation bar.
   - `Receive` + `Top-up` are consolidated into **`Add funds`**.
   - Never add filler quick-action circles, `Quick Pay` demo shortcuts, or `More` duplicates.

5. **Motion & Accessibility (`better-motion` + `better-interface`):**
   - Press scale is `active:scale-[0.96]` over `150ms` `ease-out` (never `transition-all`).
   - Gate travel/card-switch transitions with `motion-reduce:transition-none`.
   - Every icon-only button requires `aria-label` and `focus-visible:outline-2 focus-visible:outline-offset-2`.
   - Reserve `#10B981` green dots strictly for verified/connected/ready states; use neutral muted dots when disconnected.

## Before Calling Any Screen Done

- Verify in a `390×844` (and narrow `360×800`) mobile viewport with screenshots.
- Confirm zero hydration mismatches, zero horizontal overflow, and `min-w-0` on truncatable merchant/address rows.
- Confirm `npm run typecheck` and `npm test` pass, and keep `PRODUCTION_PAYMENTS_ENABLED=false` unless explicitly authorized.

## Reusable Consumer Patterns (Phase 7–8 Standards)

- **Portfolio Summaries, Network Filters & Allocation (Direction C):** Place **Spendable balance** and **Portfolio value** side-by-side in the Assets summary card with a rounded segmented allocation bar (`#FFDD00` Stablecoins, `#111111` SOL, `#D1D5DB` Other). Below the summary card, place horizontal network filter pills (`All networks`, `Solana`, `Base`, `BNB Chain`) above search. On each asset row, show uniform soft network pills (`Solana`, `Base`, `BNB Chain`) next to the token name and unit market price inline in the subtitle (`18.50 USDC · $1.00`). Sort spendable assets first, then market value descending.
- **Asset Details & Market Insights:** Every asset row opens an Asset Details card with live price, touch-scrubbable `24H / 7D / 30D / 1Y` SVG chart, balance/value card, 2×2 Market Stats (`Market Cap`, `Market Rank`, `24h Volume`, `24h Low / High`), concise `About {Symbol}` summary, and collapsed `Asset details` technical metadata.
- **Calm Charts & Touch Scrubbing:** Clamp tight-peg stablecoin charts (`<0.5%` span) to `±0.5%` padded bounds with 4-decimal `Low`/`High` labels and neutral `#111111` stroke so pegged coins never look volatile. Support pointer/touch scrubbing that swaps the header price & timestamp cleanly.
- **Currency & Percentage Formatting:** Always format USD (`$18,420.50`) and THB (`฿625,000.00`) with thousands separators (`toLocaleString("en-US", ...)`) and `tabular-nums`. Display near-zero 24h changes (`|pct| < 0.01%`) as neutral `0.00%` in `#6B7280`, never rose red.
- **Multi-Chain Clarity Without Jargon:** Omit uppercase `SPL`/`ERC20` pills and redundant `(Base)`/`(BNB Chain)` suffixes from token titles so narrow `360px` rows never truncate. Keep token avatars clean without overlapping corner stickers, use concise swap titles (`SOL → USDC`) in Activity rows, and tuck token standards/mint addresses inside collapsed `Asset details`.
- **Responsive Multi-Width Verification:** Always check `360×800`, `375×812`, `390×844`, and `430×932` mobile viewports with zero horizontal overflow (`scrollWidth <= clientWidth`) and single-line `whitespace-nowrap` filter/preset pills.
- **Unified Network Receive Selector:** Group `Solana` / `Base` / `BNB Chain` pills inside one `Add funds` Receive card, dynamically switching the QR URI (`solana:` vs `ethereum:`) and compatibility note.
- **Controls, Navigation & Empty States:** Use sliding switches (`role="switch"`, `#111111` track) for boolean preferences—never yellow pills that compete with primary CTAs. Omit `transition-colors` on floating bottom-nav active pills so tab switches are instant with zero ghost highlight, and give every icon-only nav item an explicit `aria-label`. Distinguish empty states (`Scan & Pay` CTA) from search-miss states.
- **Mobile PWA, Safe-Area & Input Zoom Prevention:** Export `viewport` (`viewportFit: "cover"`) and `manifest.webmanifest` in `layout.tsx`, use `.bf-safe-bottom` / `env(safe-area-inset-bottom)` on floating bottom nav and bottom-docked action bars, keep all mobile `<input>` elements at `text-base sm:text-xs` (`16px` on mobile) to prevent iOS Safari auto-zoom, and ensure `>=34px` touch targets with subtle `Escape` modal dismiss.
- **Payment-First Flows & Bilingual EN/TH Localization:** Auto-start the QR camera when entering Scan & Pay (with clean paste/upload fallback), validate min/max THB limits early on Amount entry, auto-refresh expired quotes on Review rather than forcing a 2-tap failure, never hijack a new QR's Pay CTA with an old pending order, support safe `"Pay again"` from valid saved QRs, and provide natural `EN | ไทย` consumer copy via `src/lib/i18n.ts`.
