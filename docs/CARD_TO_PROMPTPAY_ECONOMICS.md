# BahtFlow Card-to-PromptPay Evaluation & Economics (Workstream 06)

## 1. Path A — Card-Funded Wallet Top-Up

| Provider | Thailand (THB) | International Tourists (US/GB/SG/EU) | Solana & Base USDC | Production Blocker |
| :--- | :--- | :--- | :--- | :--- |
| **Coinbase Onramp (CDP)** | **Not supported** (`payment_currencies = []` verified live) | **Supported** (90+ countries; credit cards excluded in US; Visa/MC/Apple Pay) | **Both Solana & Base** | Requires CDP KYB / production approval + Headless Onramp API (legacy Guest Checkout deprecated June 30, 2026) |
| **Transak** | **Supported** (THB + Thai QR/banks + cards) | **Supported** | **Both Solana & Base** | Mandatory KYB approval before production API keys & JWT webhooks |
| **MoonPay** | **Supported** (THB + Visa/MC/Apple Pay) | **Supported** | **Both Solana & Base** | Mandatory KYB approval + HMAC-SHA256 webhooks |
| **Ramp Network** | **Live THB quotes** (`min ~฿231 THB`) | **Supported** (`min ~$6.79 USD`) | **Both Solana & Base** | Requires partner KYB for production checkout & webhooks |
| **Mercuryo** | **Live THB quotes** (`min ~฿700 THB`) | **Supported** (`min ~$20 USD`) | **Both Solana & Base** | Requires partner `widget_id` + IP whitelisting & KYB |

## 2. Path B — Direct Card-Funded PromptPay Payment

**Finding:** **No un-KYCed / direct pass-through card-to-third-party-PromptPay orchestrator exists.**
- **Card Network Rules (Visa & Mastercard):** Funding a wallet or quasi-cash payout requires **MCC 6051 / 4829 / 6540** with an **Account Funding Transaction (AFT)**. Using a retail MCC is prohibited (MATCH/TMF risk).
- **No 3DS Fraud Liability Shift:** Under Visa Dispute Category 10.4, **EMV 3DS provides zero fraud liability shift for MCC 6051 / 4829**. The merchant/acquirer bears 100% of stolen-card chargeback losses once an irreversible PromptPay payout settles.
- **Issuer Cash-Advance Treatment:** Issuers frequently decline MCC 6051/4829 or charge immediate cash-advance fees + APR.
- **Thai Regulatory Reality:** Bridging international cards to arbitrary PromptPay QRs requires Bank of Thailand Payment Systems Act licensing + full sender KYC (as implemented by DeepPocket, Moreta Pay, and TAGTHAi Easy Pay).

## 3. Product Economics Comparison (Estimated All-In Costs)

Assumptions: Reference FX `1 USD = 33.81 THB`; Gaian settlement fee (`max($0.10, 5% of base)` or route-governed fee); Solana transfer fee `~$0.001`; Card On-ramp `~3.9%` with `~$2.65` (`฿90`) floor (Ramp/Coinbase-like card band).

| PromptPay Amount | Gaian Settlement USDC | Path A: Individual Card Top-Up per QR | Path A: Batched $50 (`฿1,690`) Top-Up Amortized | Path B: Licensed Tourist Wallet (e.g. ~4.25% card load) |
| :--- | :---: | :---: | :---: | :---: |
| **30 THB** (`$0.89`) | *Below Gaian $1.65 min* | Not viable (below on-ramp + Gaian min) | *Below Gaian $1.65 min* | ~฿31.28 (viable only in closed-loop e-wallet) |
| **100 THB** (`$2.96`) | `~3.21 USDC` | `~$5.86` (**~98% total overhead** due to `$2.65` min card fee) | **`~$3.34` (~12.8% total)** | `~฿104.25` (~4.25% load fee) |
| **300 THB** (`$8.87`) | `~9.42 USDC` | `~$12.07` (**~36% overhead**) | **`~$9.79` (~10.3% total)** | `~฿312.75` (~4.25% load fee) |
| **1,000 THB** (`$29.58`) | `~31.16 USDC` | `~$33.81` (**~14.3% overhead**) | **`~$32.38` (~9.5% total)** | `~฿1,042.50` (~4.25% load fee) |
| **5,000 THB** (`$147.89`) | `~155.38 USDC` | `~$161.44` (**~9.2% overhead**) | **`~$161.44` (~9.2% total)** | `~฿5,212.50` (~4.25% load fee) |

**Product Conclusion:** **Batched Card Top-Up (Path A)** into the user's non-custodial wallet (`$50–$100` USDC) is dramatically more economical than per-QR card funding for everyday `100–300 THB` PromptPay purchases, and keeps chargeback liability on the Merchant-of-Record on-ramp (Coinbase / Transak / Ramp).
