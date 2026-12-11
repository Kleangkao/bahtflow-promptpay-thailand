# BahtFlow Developer & Technical Guide

This guide covers local setup, environment variables, database configuration, API routes, and verification commands for developers and technical reviewers.

For the product overview and live interactive demo, see the [main README](../README.md) or open **https://bahtflow.vercel.app/preview**.

---

## Prerequisites

- **Node.js 20+** (required for built-in `node:sqlite`)
- **npm**

## Setup From a Fresh Clone

```bash
npm install
cp .env.example .env.local
```

### Environment Variables

- `COINGECKO_API_KEY`: Server-only CoinGecko Pro (Analyst) API key used by `src/lib/market-data/coingecko.ts` and `src/app/api/market-data/route.ts`. Without it, `/preview` still loads and unpriced assets display `"unavailable"` rather than `$0`.
- `DFLOW_API_KEY`: Optional DFlow quote tier key for Solana token-to-USDC swap quotes (`src/app/api/dflow/route.ts`).
- `GAIAN_API_KEY`, `GAIAN_API_SECRET`: Optional Gaian Devnet sandbox credentials (`src/app/api/gaian/sandbox/route.ts`).
- `NEXT_PUBLIC_CDP_PROJECT_ID`: Optional Coinbase CDP embedded wallet project ID (`src/components/wallet/CdpWalletProvider.tsx`).
- `PRODUCTION_PAYMENTS_ENABLED=false`: Safety kill-switch keeping real mainnet payouts disabled by default.

### Database Setup

- **Local development (zero setup):** When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are omitted, orders and session state persist automatically to `.data/bahtflow.db` via `src/lib/db/sqlite-store.ts`.
- **Optional Supabase (production/serverless):** Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` and apply `supabase/migrations/0001_bahtflow_orders.sql` through `0004_coingecko_shared_budget.sql`.

---

## Verification Commands

```bash
npm run dev         # Start local dev server -> http://localhost:3000/preview
npm run typecheck   # TypeScript check (tsc --noEmit)
npm test            # Vitest suite (use --no-file-parallelism on Windows SQLite)
npm run build       # Production Next.js build
```

---

## Key Architecture & Implementation References

- **Interactive Demo & Checkout State:** `src/components/concepts/ConceptD2.tsx`, `src/lib/dev-preview-fixture.ts`
- **Smart Funding & Route Consistency:** `src/lib/payments/funding-planner.ts` (`buildSmartFundingPlan`, `deriveRouteExecutionSummary`)
- **Candide Kora 0-SOL Gas Sponsor:** `src/lib/gas-sponsor/candide-kora.ts`
- **DFlow Swap Engine:** `src/lib/dflow/swap-engine.ts`, `src/app/api/dflow/route.ts`
- **CoinGecko Market Data:** `src/lib/market-data/coingecko.ts`, `src/app/api/market-data/route.ts`
- **Wallet Adapters & Challenge Verification:** `src/lib/wallet/wallet-standard.ts`, `src/lib/wallet/solana-adapters.ts`, `src/app/api/orders/route.ts`
- **Supporting Docs:**
  - [CoinGecko & Exchange Rate Architecture](EXCHANGE_RATES_AND_COINGECKO.md)
  - [Payment Engine Matrix](PAYMENT_ENGINE_MATRIX.md)
  - [Multi-Chain Architecture](MULTICHAIN_ARCHITECTURE.md)
  - [Mainnet Pilot Baseline (Historical Notes)](MAINNET_PILOT_BASELINE.md)
