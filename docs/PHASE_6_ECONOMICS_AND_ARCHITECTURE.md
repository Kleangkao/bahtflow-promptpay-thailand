# BahtFlow Phase 6 — Payment Economics, Alternative Rails & Provider-Agnostic Strategy

## 1. Gaian Cost-Reduction Audit (Verified Live)

Probed `@gaian-network/sdk` (`v2.0.0`) and `https://api.gaian.network` with our active Production credentials:
- **`getOrganizationBalance`:** `"organization isn't prefund type"`
- **`quotePrefund`:** `"prefund not enabled"`
- **Active Route (`routeId: 5`):** Applies identically to **Solana USDC**, **Solana USDT**, **Base USDC**, and **BSC USDT**:
  - `5.00% protocolFeeUsd + $0.10 minimumFeeUsd` + `~0.51%` FX spread (`33.7557` vs. CoinGecko `33.93`), `tenantFeeUsd = $0.000000`, minimum base `> $1.65 USD` (`56 THB`).
- **Conclusion:** No self-service route, currency, or prefund toggle lowers Gaian's fee below `5% + $0.10` or `$1.65` min. Reduction requires direct commercial/KYB negotiation with Gaian (e.g., volume-based protocol fee / prefund tier).

## 2. Outbound PromptPay QR Alternatives Comparison

| Provider | Outbound Raw QR (Tag 29 / Tag 30)? | Funding | Verified Fees / Min | Blocker / Next Step |
| :--- | :--- | :--- | :--- | :--- |
| **Gaian** *(Baseline)* | **Yes** (Tag 29 & Tag 30) | Solana USDC/USDT, Base USDC, BSC USDT | `5% + $0.10` + `~0.51%` FX (`56 THB` min) | **Live & working** (too expensive for <฿300 everyday spend) |
| **AEON (`aeon.xyz`)** | **Documented** (`scanCode` + `402/payment`); Tag 29 parity unverified | BSC/Base/X USDT, USDC, USDG | Unverified publicly (`THB` integer amounts) | Live probe returned `404` prod / `405` WAF sandbox; requires partner IP allowlist & rate card |
| **WORPT** *(TouristDigiPay)* | **Yes** (consumer app only) | ERC-20 USDT/USDC | **`1.5% + 5 THB`**, passport KYC | Consumer app only — no B2B API |
| **Moreta Pay** | **Tag 30 business only** (blocks Tag 29) | **No crypto in TH** (card/bank only) | **`1.5%`** (+ `2.5%` card load) | Consumer app only, US/CA passports |
| **Wise Platform / Airwallex / Nium / Thunes** | **No raw QR scan** (bank account / proxy only) | Fiat / B2B treasury | Wise ~`0.5%` + `0%` FX | Cannot pay arbitrary scanned PromptPay QRs; enterprise KYB |
| **Opn (Omise) / 2C2P** | **Inbound PPQR acquiring**; outbound = bank payouts | THB | Opn `20 THB + VAT` bank payout | Not cross-border crypto-to-QR |

## 3. Minimal Provider-Agnostic Architecture Proposal

Do **not** rewrite the working Gaian engine prematurely. When a second verified outbound QR provider (e.g., AEON or a licensed Thai partner) is onboarded, extract a minimal `SettlementProviderAdapter` interface alongside `buildSmartFundingPlan`:

1. `discoverCapabilities(country, currency)` → `{ supportedChains, supportsTag29, supportsTag30, minFiat, maxFiat }`
2. `getQuote({ qrString, amountThb, chainId, settlementCurrency, userId, fromAddress })` → normalized `{ quoteId, baseUsd, providerFeeUsd, fixedFeeUsd, fxRate, totalSettlementAmount, expiresAtMs }`
3. `prepareTransfer(...)` / `submitAndTrack(...)` / `reconcileStatus(orderId)` / `normalizeError(err)`

`buildSmartFundingPlan` can then rank `(FundingRoute × SettlementProvider)` pairs by total customer cost, reliability, and ETA, keeping Gaian as fallback.

## 4. Consolidated Founder Pilot Budget (Including Gas, ATA Rent & Buffers)

- **Solana ATA Rent Note:** Creating a brand-new USDT ATA costs `2,039,280` lamports (`0.00203928 SOL ≈ $0.123` at `$60.52/SOL`).
- **Self-Payment Note:** Gaian settles THB to the Thai PromptPay beneficiary bank account (already proven on our `฿56` Mainnet milestone); using your own Thai PromptPay QR returns `฿56 × 5 = ฿280 THB` (`~$8.25`) back to your Thai bank account!
- **Funding Summary:**
  - **Solana Wallet A (Direct USDT + DFlow Swap):** `2.00 USDT` + `0.045 SOL` (`~$2.72`, covers `0.04` SOL DFlow swap + `0.00204` ATA rent buffer + gas).
  - **Solana Wallet B (`0-SOL` Kora Isolation):** `2.00 USDT` + **`0.000000 SOL`** (must be an existing USDT ATA or have `0` SOL to prove Kora pays SOL fees).
  - **Base Wallet (`0x...`, unified CDP or founder allowlist):** `2.00 USDC` + `0.00015 ETH` on Base (`~$0.40`).
  - **BSC Wallet (`0x...`):** `2.00 USDT` + `0.0005 BNB` on BSC (`~$0.30`).
  - **Coinbase Hosted Onramp *(optional, US/SG/GB card)*:** `$2.00–$5.00 USD` (`2.40%–2.50%` fee, `$0.05–$0.12`; purchased USDC remains in your wallet).
- **Net Irrecoverable Fee Cost Across All 5 Payment Tests:** **`~$1.15 USD`** (including Gaian fees, Solana/Base/BSC gas, Kora margin, and DFlow slippage; `฿280` returns to your Thai bank).
