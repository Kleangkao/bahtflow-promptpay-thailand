# BahtFlow — Crypto on PromptPay Thailand

**BahtFlow** is a consumer crypto payment and portfolio companion built for this hackathon, designed around Thailand's **PromptPay** QR rail. It pairs **live CoinGecko Pro (Analyst) market data** for multi-chain portfolio valuation and charts with **Solana** wallet connectivity, **DFlow** token-to-USDC swap routing, and **Candide Kora** 0-SOL gasless USDC transfers.

> **Start Here (`/preview`):** Open **`http://localhost:3000/preview`** (or the hosted `/preview` URL) for an instant, no-wallet-required interactive walkthrough. It combines **fixture multi-chain balances** with **live CoinGecko market valuations** and a **simulated PromptPay checkout & receipt**—no real funds or on-chain transactions are sent.

---

## Screenshots (Real `/preview` Demo)

| Home Wallet & Other Assets | Assets & Live CoinGecko Valuations |
| :---: | :---: |
| ![Home Wallet](docs/screenshots/01-home-wallet.png) | ![Assets CoinGecko](docs/screenshots/02-assets-coingecko.png) |

| Review & Confirm Checkout | Simulated Preview Receipt |
| :---: | :---: |
| ![Review Confirm](docs/screenshots/04-review-confirm.png) | ![Simulated Receipt](docs/screenshots/05-simulated-receipt.png) |

---

## Live vs. Fixture vs. Devnet vs. Gated Modes

| Mode / Layer | What It Uses | What Is Verified |
| :--- | :--- | :--- |
| **`/preview` (Interactive Demo)** | Fixture balances ([src/lib/dev-preview-fixture.ts](src/lib/dev-preview-fixture.ts)) + **Live CoinGecko Pro API** + Simulated checkout & receipt | End-to-end UI flow verified locally: live CoinGecko USD/THB valuations, 7D charts, sample `฿480.00` PromptPay QR review, and clearly labeled `Simulated (Preview only)` receipt. |
| **CoinGecko Market Data** | Server-side CoinGecko Pro (Analyst) API ([src/lib/market-data/coingecko.ts](src/lib/market-data/coingecko.ts), [src/app/api/market-data/route.ts](src/app/api/market-data/route.ts)) | Live spot prices (USD/THB), 24h changes, historical charts (`24H`/`7D`/`30D`/`1Y`), and token metadata across Solana and EVM chains. |
| **Solana Devnet (Testnet Mode)** | Browser-local Ed25519 Devnet wallet ([src/lib/devnet-wallet.ts](src/lib/devnet-wallet.ts)) + Gaian Sandbox ([src/app/api/gaian/sandbox/route.ts](src/app/api/gaian/sandbox/route.ts)) | Real Solana Devnet SPL USDC / Kora gasless transaction signing and Gaian Sandbox order verification. **No real Thai baht is sent.** |
| **Solana Mainnet (Live Mode at `/`)** | Wallet Standard / Phantom / Solflare / Coinbase CDP + DFlow + Gaian Production ([src/app/api/gaian/production/route.ts](src/app/api/gaian/production/route.ts)) | **Disabled by default** via `PRODUCTION_PAYMENTS_ENABLED=false` kill-switch. Real THB settlement is **not** claimed or verified in this submission. |

---

## What CoinGecko Powers

CoinGecko Pro (Analyst) API is called exclusively on the server (`x-cg-pro-api-key`) via [`src/lib/market-data/coingecko.ts`](src/lib/market-data/coingecko.ts) and [`src/app/api/market-data/route.ts`](src/app/api/market-data/route.ts):

- **Multi-Chain Portfolio Valuations:** Batched `GET /simple/price` and `GET /simple/token_price/{platform}` calls price held tokens in USD and THB across Solana, Base, Ethereum, BNB Chain, Arbitrum, and Polygon.
- **Long-Tail On-Chain Fallback:** `GET /onchain/simple/networks/{net}/token_price/{addresses}` (GeckoTerminal) prices long-tail DEX tokens not yet indexed by `/simple/token_price`.
- **Historical Charts & Token Details:** `GET /coins/{id}/market_chart` and `GET /coins/{id}` (plus contract variants) power the interactive `24H` / `7D` / `30D` / `1Y` charts, market cap, rank, 24h volume, and token descriptions on the **Assets** tab.
- **Strict Separation from Checkout Quotes:** CoinGecko is used **only** for portfolio valuations, `"Other assets"` estimates, and asset charts. It is **not** used for Gaian PromptPay FX rates, provider fees, or simulated checkout quotes.
- **Attribution:** Clickable **`Powered by CoinGecko API`** links (`https://www.coingecko.com/en/api`) appear on the Home `"Other assets"` card, the Home portfolio modal, the Assets portfolio header, and the asset chart/details sheet.

---

## What Solana Powers

- **Wallet Connectivity & Verification:** Supports Phantom, Solflare, Backpack, Solana Mobile Seeker / Wallet Standard (`src/lib/wallet/wallet-standard.ts`, `src/lib/wallet/solana-adapters.ts`), Coinbase CDP Embedded Wallet (`src/components/wallet/CdpWalletProvider.tsx`), and Ed25519 challenge verification (`src/app/api/orders/route.ts`).
- **Long-Tail Token Swaps (DFlow):** `src/app/api/dflow/route.ts` and `src/lib/dflow/swap-engine.ts` discover held SPL/Token-2022 tokens and fetch executable swap quotes (`inputMint -> USDC`) with slippage and price-impact checks.
- **0-SOL Gasless Transfers (Candide Kora):** `src/lib/gas-sponsor/candide-kora.ts` integrates Candide's hosted Kora JSON-RPC (`solana` / `solana-devnet`) so users without native SOL can pay transaction fees in USDC atomically.
- **Devnet & Mainnet Transaction Inspection:** `src/lib/solana-wire.ts` decodes and validates legacy SPL transfers before signing.

---

## Setup From a Fresh Clone

### 1. Prerequisites
- **Node.js 20+** (required for built-in `node:sqlite`)
- **npm**

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
```bash
cp .env.example .env.local
```
- **Required for live CoinGecko valuations & charts:** Set `COINGECKO_API_KEY` in `.env.local` (server-only; never exposed to the browser). Without it, `/preview` still loads, and unpriced assets gracefully show `"unavailable"` rather than `$0`.
- **Optional integrations:** `DFLOW_API_KEY` (DFlow quote tier), `GAIAN_API_KEY` / `GAIAN_API_SECRET` (Gaian Devnet sandbox), `NEXT_PUBLIC_CDP_PROJECT_ID` (Coinbase CDP).
- **Safety default:** Keep `PRODUCTION_PAYMENTS_ENABLED=false` so no real mainnet payments can be triggered.

### 4. Database Setup
- **Local development (zero setup):** If `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are omitted, the app automatically persists orders and session state in a local SQLite database at `.data/bahtflow.db` (`src/lib/db/sqlite-store.ts`).
- **Production / Serverless (optional Supabase):** Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` and apply the SQL migrations in `supabase/migrations/` (`0001_bahtflow_orders.sql` through `0004_coingecko_shared_budget.sql`).

### 5. Run & Verify
```bash
npm run dev         # Start local dev server -> open http://localhost:3000/preview
npm run typecheck   # TypeScript check (tsc --noEmit)
npm test            # Run Vitest suite
npm run build       # Production Next.js build
```
