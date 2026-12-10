# BahtFlow Mainnet Pilot Baseline (v1)

**Milestone:** First end-to-end Solana Mainnet → Thai PromptPay (`฿56.00 THB`) payment completed and reconciled on **2026-12-06** via Concept D2 (`/concepts/d2`).  
**Design Baseline Preserved:** [DESIGN.md](../DESIGN.md) & [bahtflow-design](../.agents/skills/bahtflow-design/SKILL.md) (Design B, Poppins + Noto Sans Thai).  
**Production Kill-Switch:** `PRODUCTION_PAYMENTS_ENABLED=false` (default safe state).

---

## 1. Operational Lessons & Implemented Safeguards

1. **Wallet Identity Persistence & Multi-Wallet Isolation**
   - *Lesson:* Background Coinbase CDP auto-linking (`POST /api/orders` `linkAccount`) previously overwrote an already-verified external Phantom wallet in SQLite, and Concept D2 parsed `challenge` and `/api/gaian/onboarding` (`gaianUserId`, uppercase `APPROVED`) with mismatched field names.
   - *Safeguard:* `POST /api/orders` (`linkAccount`) preserves `external-ed25519-verified` wallets against non-explicit `coinbase-cdp` auto-links; Concept D2 uses sequence guards (`balanceSeqRef`, `quoteSeqRef`), per-address adapter maps, and wallet-scoped `Activity` and pending-order recovery.

2. **Phantom Transaction Compatibility**
   - *Lesson:* Phantom injects account-less `ComputeBudget` instructions (and optionally read-only `Lighthouse` guards) when signing legacy SPL transfers, which initially caused `verifyDirectUsdcTransferTx` to reject valid signed transactions.
   - *Safeguard:* `verifyDirectUsdcTransferTx` in [src/lib/gas-sponsor/candide-kora.ts](../src/lib/gas-sponsor/candide-kora.ts) allowlists only account-less `ComputeBudget` and read-only `Lighthouse` instructions while strictly enforcing `feePayer`, `userAta`, `depositAta`, `expectedSettlementBaseUnits`, and user signature.

3. **Single-Order Execution & Recovery**
   - *Lesson:* Applying `assertSingleFounderPilotPaymentAllowed` unconditionally to `prepareGasless` and `submitGasless` blocked the just-created `SUBMITTING` order from preparing its own USDC transfer.
   - *Safeguard:* [src/app/api/gaian/production/route.ts](../src/app/api/gaian/production/route.ts) blocks new `quote` / `placeOrder` calls when an active order exists, while permitting `prepareGasless` / `submitGasless` to complete that exact matching `SUBMITTING` `providerOrderId`. Concept D2 exposes `Resume & Pay` (1 signature, zero second swap) and allows read-only `getOrderStatus` reconciliation even when `PRODUCTION_PAYMENTS_ENABLED=false`.

4. **On-Chain Confirmation Before Gaian Deposit Verification**
   - *Lesson:* Returning immediately after `sendRawTransaction` caused `verifyOrder` to hit Gaian before Solana confirmed the transfer, leaving Gaian in `awaiting_deposit` until manually re-verified.
   - *Safeguard:* `submitGasless` in [src/app/api/gaian/production/route.ts](../src/app/api/gaian/production/route.ts) now awaits `conn.confirmTransaction(sig, "confirmed")` before returning to the client.

5. **Merchant Settlement Before Marking Success**
   - *Lesson:* On-chain confirmation (`ONCHAIN_CONFIRMED`) only proves USDC left the user's wallet; Gaian fiat payout (`status: 4 / processing` → `status: 10 / completed`) settles asynchronously afterward.
   - *Safeguard:* Concept D2 only marks an order `MERCHANT_SETTLED` and displays a confirmed `Paid` receipt after Gaian `getOrderStatus` returns `status === 10`. Simulated receipts are restricted strictly to explicit `Demo` mode.

6. **Actual Pilot Costs & Ledger Record (Redacted for Public Repo)**
   - **DFlow Swap** (`[REDACTED_TX_SIG]`): `0.013637958 SOL` total delta (incl. `0.000006161 SOL` fee) → `+0.826889 USDC`.
   - **Gaian USDC Payment** (`[REDACTED_TX_SIG]`): `1.839082 USDC` (`$1.656269` THB + `$0.182813` Gaian fee at `1 USD = ฿33.8109`) + `0.000080 SOL` Direct SOL gas (`0 SOL` ATA rent).
   - **Final Balances** (`[REDACTED_WALLET_ADDRESS]`): `0.034793098 SOL` and `0.007407 USDC`.
   - **Recipient Payout:** `฿56.00 THB` received in Thai bank account (`[REDACTED_PROMPTPAY_ID]`), fulfilled via Gaian local LP/P2P payout rail.

---

## 2. Automated vs. Manual Developer Intervention

| Step | Status During First Pilot | Current Baseline State |
|---|---|---|
| DFlow SOL → USDC shortfall swap | Automated in UI (`Convert & Pay`) | Automated |
| Phantom ownership persistence across CDP reloads | Required manual re-verification after overwrite | **Automated** (server-side guard in `/api/orders`) |
| Resuming `SUBMITTING` order without `409` self-block | Required backend fix & Option A `Resume & Pay` | **Automated** (`prepareGasless` & UI recovery) |
| Phantom `ComputeBudget` / `Lighthouse` tx validation | Required validator fix | **Automated** (allowlisted in `candide-kora.ts`) |
| Awaiting Solana confirmation before Gaian `verifyOrder` | **Manual** CLI `verifyOrder` call | **Automated** (`confirmTransaction` in `submitGasless`) |
| Final `status: 10` (`MERCHANT_SETTLED`) & Activity sync after timeout | **Manual** CLI poll + SQLite/Activity update | Partial: UI polls 30s; if Gaian takes longer, user taps **Check status** on Home |
| Thai THB corporate/branded sender name | Not supported (arrived from individual GSB account) | **Open / External** (requires licensed Thai PSP rail via Gaian) |
