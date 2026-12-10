# BahtFlow Phase 5 — Payment Economics, Scalability & Consolidated Pilot Plan

## 1. Verified Payment Economics Audit

**Source of Fees (Verified Live via Non-Settling Gaian Production `POST /api/v2/quote` + CoinGecko Analyst `/simple/price`):**
- **CoinGecko Indicative Reference Rate (at probe):** `1 USDC = ฿33.93 THB`, `1 USDT = ฿33.92 THB`, `1 SOL = $60.52`.
- **Gaian Provider Exchange Rate:** `33.7557 THB/USD` (`~0.51%` FX spread vs CoinGecko market reference).
- **Gaian Provider Fee Formula (NOT `max($0.10, 5%)` — it is additive!):**
  $$\text{Total Settlement} = \text{Base USD} + (5.00\% \times \text{Base USD}) + \$0.10\text{ flat}$$
  where `tenantFeeUsd = $0.000000` (BahtFlow charges **$0** markup).
- **Minimum Order:** Amounts `<= $1.65 USD` (`20 THB`, `30 THB`) are rejected by Gaian Production across all 4 routes (`"Amount must be greater than $1.65"`). Dynamic minimum is `56 THB`.
- **Blockchain Gas & Sponsorship Margin:**
  - **Solana Direct (SOL):** `~0.000005 SOL ≈ $0.0003`.
  - **Solana Kora 0-SOL:** `7,001` lamports → **`$0.000424` USDC** / **`$0.000425` USDT** (includes Kora's 5% margin on gas lamports only).
  - **Base USDC:** `40,464` gas @ `9.45M` wei ≈ `0.00000038 ETH ≈ ~$0.001`.
  - **BSC USDT:** `29,778` gas @ `50M` wei ≈ `0.00000149 BNB ≈ ~$0.001`.
  - **DFlow Shortfall Swap:** `<= 0.50%` max slippage (`<0.1%` typical for SOL/USDC) + `0.000005 SOL`.

| THB Amount | Gaian Base USD | Gaian 5% + $0.10 Fee | Gaian Total (`USDC`/`USDT`) | Gas (Direct / Kora) | Total Customer Auth (Direct) | Effective Cost % vs Market (`33.93`) |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **20 THB** | — | — | *Rejected (`< $1.65`)* | — | — | N/A |
| **30 THB** | — | — | *Rejected (`< $1.65`)* | — | — | N/A |
| **56 THB** (`$1.6505` mkt) | `$1.6590` | `$0.1829` | **`1.8419`** | `$0.0003` / `$0.0004` | `$1.8422` | **~11.6%** *(driven by `$0.10` flat min)* |
| **100 THB** (`$2.9472` mkt) | `$2.9625` | `$0.2481` | **`3.2106`** | `$0.0003` / `$0.0004` | `$3.2109` | **~8.9%** |
| **300 THB** (`$8.8417` mkt) | `$8.8874` | `$0.5444` | **`9.4318`** | `$0.0003` / `$0.0004` | `$9.4321` | **~6.7%** |
| **500 THB** (`$14.7362` mkt) | `$14.8123` | `$0.8406` | **`15.6529`** | `$0.0003` / `$0.0004` | `$15.6532` | **~6.2%** |
| **1,000 THB** (`$29.4724` mkt) | `$29.6246` | `$1.5812` | **`31.2058`** | `$0.0003` / `$0.0004` | `$31.2061` | **~5.9%** |
| **5,000 THB** (`$147.3622` mkt) | `$148.1230` | `$7.5062` | **`155.6292`** | `$0.0003` / `$0.0004` | `$155.6295` | **~5.6%** |

*Note: Solana USDC, Solana USDT, Base USDC, and BSC USDT return the exact same Gaian `settlementAmount` (`routeId: 5`).*

---

## 2. CoinGecko Analyst Scalability Estimate (`500,000` credits/month, `500` RPM)

Assumptions: Each user session batches native + SPL/ERC-20 prices into `2` calls (`30s` price TTL, `60s` negative cache, `120s` chart TTL), ~`2` sessions/day, warm Vercel container sharing.

| Active Users | Estimated Monthly Credits | % of `500,000` Allowance | Action Needed |
| :---: | :---: | :---: | :--- |
| **100 MAU** | `~3,000 – 6,000` | `~1.2%` | None (well within free cache headroom) |
| **1,000 MAU** | `~30,000 – 60,000` | `~12%` | None (per-instance cache + 60s negative cache sufficient) |
| **10,000 MAU** | `~250,000 – 450,000` | `~50% – 90%` | Increase `PRICE_CACHE_TTL_MS` to `60s–90s` or add shared Supabase/KV price snapshot cache |

`GET /api/market-data?checkKey=1` is gated behind session/admin auth + `5`-minute cache + `6 RPM` rate limit.

---

## 3. Consolidated One-Session Live Pilot Plan (Minimum Cost)

All 5–6 live checks can be completed in **one consolidated 15-minute session** using **1 unified Coinbase Email Wallet** (which provides both Solana + Base/BSC addresses) plus optional external wallet, sending `56 THB` (`~1.84 USDC/USDT`) to your own PromptPay QR (so THB funds return directly to your Thai bank account!):

| # | Test Case | Min Required Funding | Expected Cost (Fee + Gas) | Success Criteria |
| :---: | :--- | :--- | :--- | :--- |
| **0** | **Unified Email Wallet Migration** | `$0` (existing email) | `$0` | Sign out/in once → verify existing Solana address restored + `cdpEvmAddress` (`0x...`) provisioned under same user + `Add funds` & `Assets` show both. |
| **1** | **Solana USDT Direct (SOL gas)** | `2.00 USDT` + `0.003 SOL` | `~$0.183` Gaian fee + `$0.0003` gas (`฿56` settles to your bank) | `Review` auto-selects USDT → `1` signature → `verifyOrder` + `MERCHANT_SETTLED` receipt. |
| **2** | **Solana USDT Gasless (Kora `0-SOL`)** | `2.00 USDT` (use a `0 SOL` wallet or force Kora) | `~$0.183` + `$0.0004` USDT Kora fee (`฿56` returns) | `0 SOL` wallet succeeds with `1` signature; Kora pays SOL fee. |
| **3** | **DFlow Shortfall Swap → Settlement** | `0.04 SOL` (~`$2.40`) + `0 USDC` | `~$0.19` fee/slippage (`฿56` returns) | `2` signatures (`DFlow swap` → `USDC transfer`) → `MERCHANT_SETTLED`. |
| **4** | **Base (`8453`) USDC Direct** *(Founder Allowlist)* | `2.00 USDC` + `0.0001 ETH` on Base | `~$0.183` + `~$0.001` Base ETH (`฿56` returns) | `EVM_FOUNDER_ALLOWLIST_EMAILS` enabled → ERC-20 `Transfer` log verified (`>=2` confs) → `MERCHANT_SETTLED`. |
| **5** | **BSC (`56`) USDT Direct** *(Founder Allowlist)* | `2.00 USDT` + `0.0005 BNB` on BSC | `~$0.183` + `~$0.001` BNB (`฿56` returns) | `Transfer` log verified (`>=3` confs) → `MERCHANT_SETTLED`. |
| **6** | **Coinbase Hosted Onramp** *(Optional, US/SG/GB card)* | `$5.00 USD` card | `~$0.12` (`2.44%` Coinbase fee; `~$4.88 USDC` kept in wallet) | `pay.coinbase.com` completes + USDC lands in Solana/Base wallet. |

**Total Net Pilot Cost (Fees Only, since `฿56 × 5 = ฿280` returns to your own Thai bank):** **`~$1.10 USD` total across all 5 payment tests** (plus ~$5 refundable/usable USDC if running Test 6).
