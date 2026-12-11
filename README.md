![BahtFlow Hero Banner](docs/screenshots/hero-banner.png)

# BahtFlow

**Crypto in, Thai Baht out.**

You hold crypto, but your local cafe in Thailand takes PromptPay. BahtFlow brings those two worlds together so you can turn the crypto you already hold into everyday spending through Thai PromptPay QRs.

BahtFlow is a consumer payment app built for Thailand, not a general-purpose trading wallet or portfolio analytics dashboard. Wallet onboarding, live market valuations, and routing exist for one job: helping you pay Thai PromptPay QRs clearly and easily.

---

## Try BahtFlow

- **Interactive Demo (Recommended):** https://bahtflow.vercel.app/preview (no wallet setup or real money required)
- **Live App (Mainnet payouts disabled by default):** https://bahtflow.vercel.app
- **Demo Video (< 3 minutes):** `TODO` (add hosted link once uploaded)

> **About `/preview`:** The interactive demo pairs **fixture wallet balances** with **live CoinGecko market prices** and a **simulated PromptPay checkout and receipt**. No real funds or on-chain transactions are sent.

---

## How BahtFlow Works

1. **Get started in seconds:** Sign in with your email via Coinbase embedded wallets or connect an existing Solana wallet like Phantom or Seeker Seed Vault.
2. **Know your spending power with CoinGecko:** See what your crypto is worth in USD and Thai Baht before you scan, so you know how much you can spend.
3. **Scan or upload a PromptPay QR:** Open Scan & Pay, upload a supported Thai PromptPay QR image (or try the built-in sample QR in `/preview`), and see the exact Thai Baht amount.
4. **Review amount, route, and fees:** Smart Funding checks your spendable USDC first, shows the conversion and provider fee breakdown, and lets you choose a supported route such as `USDC (0 SOL)`.
5. **Confirm and track:** Complete the simulated payment to view your receipt (`Simulated Preview · Not a Real Payment`), watch your Spendable Balance update, and inspect the new record in Activity.

---

## Product Screenshots

Captured from the latest `/preview` build:

| Home & Spendable Balance | Solana Assets (CoinGecko) |
| :---: | :---: |
| ![Home Wallet](docs/screenshots/01-home-wallet.png) | ![Assets CoinGecko](docs/screenshots/02-assets-coingecko.png) |

| SOL 7D Historical Chart | Review & Confirm (`USDC (0 SOL)`) | Simulated Receipt (`Candide Kora`) |
| :---: | :---: | :---: |
| ![SOL Chart](docs/screenshots/03-sol-chart-coingecko.png) | ![Review Confirm](docs/screenshots/04-review-confirm.png) | ![Simulated Receipt](docs/screenshots/05-simulated-receipt.png) |

---

## Why CoinGecko Matters

When you spend crypto in Thailand, you think in Thai Baht. CoinGecko gives BahtFlow live USD and THB market valuations (`GET /simple/price`, `GET /simple/token_price/{platform}`, GeckoTerminal on-chain fallback, and `GET /coins/{id}/market_chart`) so you can see what your holdings are worth before you pay.

- **User benefit:** Clear USD and THB spending power on Home, in the portfolio modal, and across `24H` / `7D` / `30D` / `1Y` asset charts.
- **Honest separation:** CoinGecko powers market valuations and historical charts only. It is never presented as an executable checkout quote, which comes separately from the payment provider during checkout.
- **Attribution:** Clickable **`Powered by CoinGecko API`** links appear wherever CoinGecko data is displayed.

---

## Smart Funding, DFlow & Gas Abstraction

Paying with crypto should not require juggling gas tokens or manual swaps before lunch:

- **Smart Funding ([`src/lib/payments/funding-planner.ts`](src/lib/payments/funding-planner.ts)):** Evaluates your balances and selects a supported payment route.
- **DFlow (`src/app/api/dflow/route.ts`):** Handles Solana token-to-USDC conversion when your spendable USDC balance is short. Not every transaction needs a swap.
- **Candide Kora (`src/lib/gas-sponsor/candide-kora.ts`):** Lets supported Solana routes cover network gas in USDC (`USDC (0 SOL)`) instead of requiring native SOL.
- **Coinbase (`src/components/wallet/CdpWalletProvider.tsx`):** Powers simple email-based embedded wallet onboarding alongside existing Solana wallet adapters.
- **Gaian (`src/app/api/gaian/`):** Handles supported PromptPay QR quoting and settlement in sandbox/production flows.

---

## Current Capabilities & Limitations

- **Interactive Demo (`/preview`):** End-to-end stateful UI using fixture balances, live CoinGecko API prices, real QR image decoding/sample QR, and simulated receipts (`Simulated Preview · Not a Real Payment`).
- **Solana Devnet (Testnet Mode):** Verified Solana Devnet SPL USDC and Candide Kora 0-SOL transaction signing against Gaian Sandbox. No real Thai Baht is sent in Testnet mode.
- **Production Mainnet (`/`):** Disabled by default (`PRODUCTION_PAYMENTS_ENABLED=false`). Real Thai Baht settlement is not enabled or claimed in this public demo.
- **Gated / Out-of-Scope:** Base and BNB Chain payment execution remain gated (`MULTICHAIN_PAYMENTS_ENABLED` disabled by default). Hosted card-to-PromptPay funding is not enabled in this demo.

---

## Developer Setup

### Prerequisites
- Node.js 20+ (required for built-in `node:sqlite`)
- npm

### Run Locally
```bash
npm install
cp .env.example .env.local
```

Set `COINGECKO_API_KEY` in `.env.local` for live CoinGecko valuations and charts (server-side only; `/preview` still loads gracefully without it). Keep `PRODUCTION_PAYMENTS_ENABLED=false`. Without Supabase env vars, orders and session state persist automatically to a local SQLite database at `.data/bahtflow.db`.

```bash
npm run dev         # Open http://localhost:3000/preview
npm run typecheck   # TypeScript check
npm test            # Vitest suite
npm run build       # Production build
```

### Detailed Technical Documentation
- [CoinGecko & Exchange Rate Architecture](docs/EXCHANGE_RATES_AND_COINGECKO.md)
- [Payment Engine Matrix](docs/PAYMENT_ENGINE_MATRIX.md)
- [Multi-Chain Architecture](docs/MULTICHAIN_ARCHITECTURE.md)
- [Mainnet Pilot Baseline (Historical Notes)](docs/MAINNET_PILOT_BASELINE.md)
