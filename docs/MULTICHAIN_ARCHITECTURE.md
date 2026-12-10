# BahtFlow Multi-Chain Architecture (Workstream 05)

## 1. Gaian Production Direct Chain Discovery (Thailand PromptPay)

Probed directly via non-settling `POST /api/v2/quote` against `https://api.gaian.network`:

| Chain | Chain ID | USDC | USDT | Recommended Path |
| :--- | :---: | :--- | :--- | :--- |
| **Solana** | `101` | **Direct (`routeId: 5`)** | **Direct (`routeId: 5`)** | Direct settlement (SOL gas or Kora 0-SOL) |
| **Base** | `8453` | **Direct (`routeId: 5`)** | Not supported | **Direct Base USDC settlement (no bridge)** |
| **BNB Chain (BSC)** | `56` | Not supported | **Direct (`routeId: 5`)** | **Direct BSC USDT settlement (no bridge)** |
| **Ethereum** | `1` | `unsupported chainId: 1` | `unsupported chainId: 1` | Bridge to Solana USDC via Mayan Swift / Circle CCTP v2 |
| **Arbitrum** | `42161` | `unsupported chainId: 42161` | `unsupported chainId: 42161` | Bridge to Solana USDC via Mayan Swift / Circle CCTP v2 |
| **Polygon** | `137` | `unsupported chainId: 137` | `unsupported chainId: 137` | Bridge to Solana USDC via Mayan Swift / Circle CCTP v2 |
| **Optimism** | `10` | `unsupported chainId: 10` | `unsupported chainId: 10` | Bridge to Solana USDC via Mayan Swift / Circle CCTP v2 |

## 2. EVM Wallet Architecture & Identity Separation

- Implemented dynamic **EIP-6963** + **EIP-1193** discovery in `src/lib/wallet/evm-adapters.ts`.
- EVM (`0x...`) addresses are strictly separated from Solana (`base58`) addresses and never auto-merged by email/display name.

## 3. Cross-Chain Recovery & Safety Invariants

- Never send an unsupported/wrapped token directly to a Gaian deposit address.
- For bridged chains (Ethereum, Arbitrum, Polygon), funds deliver to the user's verified destination Solana wallet first, and a **fresh Gaian settlement quote** is created after bridge finality (preventing expired-quote failures).
- Multi-chain payment execution remains gated behind `MULTICHAIN_PAYMENTS_ENABLED=true` until full EVM transaction verification and webhook reconciliation are tested end-to-end.
