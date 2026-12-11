![BahtFlow](docs/screenshots/hero-banner.png)

# BahtFlow

**Crypto in, Thai Baht out.**

[**Try the Interactive Demo →**](https://bahtflow.vercel.app/preview) · [Website](https://bahtflow.vercel.app) · [Open App](https://bahtflow.vercel.app/app)

---

## The Problem

You hold crypto, but everyday life in Thailand runs on PromptPay. From street food to your morning coffee, merchants expect a simple Thai Baht QR scan. Owning crypto and being able to spend it are still two completely different worlds.

![The Problem and Vision](docs/screenshots/story-problem-bridge.png)

## Our Vision

Make crypto useful beyond the wallet. BahtFlow brings the crypto you already hold into everyday payment experiences in Thailand, without asking you to think like a trader or manage blockchain plumbing at checkout.

---

## The Product Experience

BahtFlow turns a familiar Thai PromptPay QR scan into a clear, four-step payment flow:

1. **Start your way:** Sign in with just your email or connect an existing Solana wallet like Phantom or Seeker Seed Vault.
2. **Know your spending power:** See what your crypto is worth in USD and Thai Baht before you scan.
3. **Scan or upload a PromptPay QR:** Load a supported Thai PromptPay QR and see the exact Thai Baht amount immediately.
4. **Review and pay:** Check the crypto total, funding route, and fees, then confirm.

![The PromptPay Payment Journey](docs/screenshots/story-checkout-flow.png)

---

## Why CoinGecko Matters

When you are about to pay for lunch in Bangkok, token quantities alone do not tell you what you can afford. Live market data from CoinGecko translates your holdings into real-time USD and Thai Baht valuations and historical charts, so you always know your spending power before you pay.

![CoinGecko Live Valuations](docs/screenshots/story-coingecko-power.png)

CoinGecko powers market valuations and historical price charts only, with clickable **`Powered by CoinGecko API`** attribution wherever data is shown. Executable payment quotes and fees are provided separately during checkout.

---

## What Makes BahtFlow Different

Spending crypto at a cafe should not require holding native gas tokens or running manual swaps beforehand. Behind the scenes, BahtFlow simplifies the route for you:

- **Smart Funding:** Checks your spendable USDC first and selects a supported payment route automatically.
- **DFlow Conversion (When Needed):** Converts other supported Solana tokens into USDC only when your spendable balance is short.
- **Candide Kora (0-SOL Gas):** Lets supported Solana transactions cover network gas in USDC (`USDC (0 SOL)`) instead of requiring native SOL.
- **Coinbase & Gaian:** Simple email wallet onboarding alongside existing Solana wallets, paired with Gaian for supported PromptPay settlement flows.

---

## Experience BahtFlow

You do not need to install anything, connect a wallet, or spend real money to try BahtFlow.

- **Website:** [bahtflow.vercel.app](https://bahtflow.vercel.app)
- **Interactive Demo:** [**bahtflow.vercel.app/preview**](https://bahtflow.vercel.app/preview)
- **Live App:** [bahtflow.vercel.app/app](https://bahtflow.vercel.app/app)
- **Product Video (< 3 minutes):** `TODO` (add hosted link once uploaded)

The interactive demo combines live CoinGecko market prices with fixture balances and a clearly labeled simulated checkout and receipt (`Simulated Preview · Not a Real Payment`), updating your demo Home balance and Activity history in real time.

---

## Current Product Availability

- **Interactive Demo (`/preview`):** Available publicly today with live CoinGecko market data, real QR image decoding, sample PromptPay QRs, and simulated payments and receipts.
- **Solana Devnet (Testnet Mode):** Verified Solana Devnet SPL USDC and Candide Kora 0-SOL transaction signing against Gaian Sandbox. No real Thai Baht is sent.
- **Live Mainnet (`/app`):** Production payouts are disabled by default (`PRODUCTION_PAYMENTS_ENABLED=false`). Real Thai Baht settlement is not enabled or claimed in this public demo.
- **Other Networks:** Base and BNB Chain execution remain gated and are not presented as generally available.

---

## For Developers & Technical Reviewers

Looking to run BahtFlow locally, inspect API integrations, or review technical architecture?

- [Developer Setup & Technical Guide](docs/DEVELOPMENT.md)
- [CoinGecko & Exchange Rate Architecture](docs/EXCHANGE_RATES_AND_COINGECKO.md)
- [Payment Engine Matrix](docs/PAYMENT_ENGINE_MATRIX.md)
- [Multi-Chain Architecture](docs/MULTICHAIN_ARCHITECTURE.md)
- [Mainnet Pilot Baseline (Historical Notes)](docs/MAINNET_PILOT_BASELINE.md)
