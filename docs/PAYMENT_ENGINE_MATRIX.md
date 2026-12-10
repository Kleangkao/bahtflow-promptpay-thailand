# BahtFlow Payment Engine & Gas Abstraction Matrix (Workstream 04)

Verified against live Mainnet RPCs, Candide Hosted Kora Mainnet (`https://api.candide.dev/public/v3/solana`), DFlow Trade API (`https://quote-api.dflow.net`), and Gaian Production API (`https://api.gaian.network`).

## Supported Payment Matrix

| Funding Scenario | Signatures | Fee Payer | Status | Notes |
| :--- | :---: | :--- | :--- | :--- |
| **Solana USDC (Direct SOL gas)** | 1 | User (`SOL >= 0.00205`) | **Live Verified & Production Enabled** | Lowest cost (~$0.001 SOL). Handles missing deposit ATA creation automatically (`CreateIdempotent`). |
| **Solana USDC (0-SOL via Candide Kora)** | 1 | Candide Kora (`CyTi1U...`) | **Live Verified & Production Enabled** | Zero SOL required when deposit ATA exists; user pays ~0.005 USDC fee atomically in the same tx (`5%` Kora margin). |
| **Solana USDT (Direct SOL gas / Kora)** | 1 | User or Candide Kora | **API Verified (Gaian + Kora)** | Gaian Production `routeId: 5` accepts `Solana (101) USDT` directly, and Kora `getSupportedTokens` includes `Es9vMF...` (USDT). Eliminates unnecessary USDT->USDC swap. |
| **Solana Non-USDC SPL / SOL (DFlow Auto-Convert)** | 2 | User (`SOL >= 0.0005`) | **Live Quote & Simulation Verified** | Converts **only the USDC shortfall** via DFlow `VersionedTransaction` (`/order`), then executes settlement transfer. |
| **Single-Signature Swap + Settlement Transfer** | 1 | N/A | **Not Supported by Public Kora / DFlow `/order`** | DFlow `/order` returns an opaque compiled `VersionedTransaction` with ALTs, and Candide's hosted Kora `allowed_programs` excludes Jupiter/DFlow swap routers (`JUP6...`). Preserving a clear 2-step flow prevents unsafe tx mutation or size-limit failures. |
| **Token-2022 Gas Sponsorship** | N/A | N/A | **Disabled on Hosted Kora** | Kora `getConfig` shows `fee_payer_policy.token_2022.allow_transfer: false` and `transfer_hook_policy: "deny_all"`. Token-2022 assets with liquidity route via DFlow swap -> USDC first. |
| **Base USDC (Direct Gaian Settlement)** | 1 | User (Base ETH) | **Gaian Quote Verified (`chainId: 8453`)** | Supported directly by Gaian Production (`routeId: 5`) without bridging. |
| **BNB Chain USDT (Direct Gaian Settlement)** | 1 | User (BNB) | **Gaian Quote Verified (`chainId: 56`)** | Supported directly by Gaian Production (`routeId: 5`) without bridging. |
