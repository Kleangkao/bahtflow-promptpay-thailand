/**
 * Unified BahtFlow Interactive Demo Wallet Fixture.
 *
 * Used exclusively by `/preview` (`allowPreviewMode = true`) so product reviewers
 * can explore a single connected, fully populated multi-chain BahtFlow account
 * with real CoinGecko market valuations and simulated execution — completely
 * isolated from live user funds and Production execution.
 */

import type { MainnetWalletBalances } from "@/lib/dflow/swap-engine";
import { DFLOW_TOKENS } from "@/lib/dflow/swap-engine";
import type { SessionActivityState } from "@/lib/activity-store";

export function isPreviewEnvironment(): boolean {
  return (
    process.env.NODE_ENV === "development" ||
    process.env.NEXT_PUBLIC_VERCEL_ENV === "preview"
  );
}

export const DEMO_WALLET_SOL_PRIMARY = "6eFxgYafG4s1cX6UfPGqbtRfnsWh9GKhB4ER28zsWDLK";
export const DEMO_WALLET_SOL_SECONDARY = "9xKpQmR7wVz2nB5cL8jD4fH3tY6uM1sA2vE5pW8r9xKp";
export const DEMO_WALLET_EVM = "0x71C9A2E4B5D8F102938475610293847561029A2E";
export const DEMO_SAMPLE_QR =
  "00020101021229370016A0000006770101110113006681234567853037645802TH5406480.006304FAAC";

export const DEMO_CONNECTED_WALLETS: Array<{
  id: string;
  provider: "coinbase-cdp" | "phantom" | "solflare" | "wallet-standard";
  label: string;
  address: string;
  iconUrl?: string;
}> = [
  {
    id: `coinbase-cdp:${DEMO_WALLET_SOL_PRIMARY}`,
    provider: "coinbase-cdp",
    label: "Coinbase Email",
    address: DEMO_WALLET_SOL_PRIMARY,
  },
  {
    id: `phantom:${DEMO_WALLET_SOL_SECONDARY}`,
    provider: "phantom",
    label: "Phantom",
    address: DEMO_WALLET_SOL_SECONDARY,
  },
];

export const DEMO_MAINNET_BALANCES: MainnetWalletBalances = {
  walletAddress: DEMO_WALLET_SOL_PRIMARY,
  sol: 0.85,
  usdc: 142.5,
  usdt: 24.0,
  jup: 45.0,
  assets: [
    {
      mint: DFLOW_TOKENS.SOL.mint,
      symbol: "SOL",
      name: "Solana",
      decimals: 9,
      balanceUi: 0.85,
      isNativeSol: true,
      tokenStandard: "native",
      isFrozen: false,
      eligible: true,
      routeSummary: "Orca → Raydium",
    },
    {
      mint: DFLOW_TOKENS.USDT.mint,
      symbol: "USDT",
      name: "Tether USD",
      decimals: 6,
      balanceUi: 24.0,
      isNativeSol: false,
      tokenStandard: "spl",
      isFrozen: false,
      eligible: true,
      routeSummary: "Whirlpool",
    },
    {
      mint: DFLOW_TOKENS.JUP.mint,
      symbol: "JUP",
      name: "Jupiter",
      decimals: 6,
      balanceUi: 45.0,
      isNativeSol: false,
      tokenStandard: "spl",
      isFrozen: false,
      eligible: true,
      routeSummary: "Meteora",
    },
  ],
};

export const DEMO_EVM_BALANCES = [
  {
    chain: "base" as const,
    addressOrMint: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    balanceUi: 18.5,
    spendableForPromptPay: true,
  },
  {
    chain: "base" as const,
    addressOrMint: "native",
    symbol: "ETH",
    name: "Ethereum",
    decimals: 18,
    balanceUi: 0.045,
    spendableForPromptPay: false,
  },
  {
    chain: "bsc" as const,
    addressOrMint: "0x55d398326f99059fF775485246999027B3197955",
    symbol: "USDT",
    name: "Tether USD",
    decimals: 18,
    balanceUi: 12.0,
    spendableForPromptPay: true,
  },
  {
    chain: "bsc" as const,
    addressOrMint: "native",
    symbol: "BNB",
    name: "BNB",
    decimals: 18,
    balanceUi: 0.18,
    spendableForPromptPay: false,
  },
];

export const DEMO_ACTIVITY: SessionActivityState["records"] = [
  {
    id: "demo_act_1",
    matchKey: "biller:4821",
    kind: "pay",
    providerRecipientName: "Mango Tree Silom",
    identifierLabel: "Biller •••• 4821",
    emoji: "🍽️",
    rememberEligible: true,
    amountThb: 480.0,
    amountUsd: 14.98,
    feeUsd: 0.81,
    ref: "BF-849201",
    time: "Today, 13:42",
    createdAt: Date.now() - 3_600_000,
    status: "Paid",
    networkScope: "mainnet",
    walletAddress: DEMO_WALLET_SOL_PRIMARY,
    isSimulated: true,
    rawQr: DEMO_SAMPLE_QR,
  },
  {
    id: "demo_act_pending",
    matchKey: "promptpay:7741",
    kind: "pay",
    providerRecipientName: "Chatuchak Coffee",
    identifierLabel: "Pending settlement",
    emoji: "☕",
    rememberEligible: true,
    amountThb: 185.0,
    amountUsd: 5.86,
    feeUsd: 0.37,
    ref: "BF-849198",
    time: "Today, 12:18 · Pending",
    createdAt: Date.now() - 7_200_000,
    status: "Simulated",
    networkScope: "mainnet",
    walletAddress: DEMO_WALLET_SOL_PRIMARY,
    isSimulated: true,
    rawQr: DEMO_SAMPLE_QR,
  },
  {
    id: "demo_act_conv_1",
    matchKey: "convert:sol-usdc",
    kind: "convert",
    providerRecipientName: "SOL → USDC",
    identifierLabel: "0.50 SOL · Swap",
    emoji: "🔄",
    rememberEligible: false,
    amountThb: 0,
    amountUsd: 30.25,
    feeUsd: 0.02,
    ref: "SW-440192",
    time: "Today, 11:10",
    createdAt: Date.now() - 10_800_000,
    status: "Simulated",
    networkScope: "mainnet",
    walletAddress: DEMO_WALLET_SOL_PRIMARY,
    isSimulated: true,
    rawQr: DEMO_SAMPLE_QR,
  },
  {
    id: "demo_act_2",
    matchKey: "biller:1104",
    kind: "pay",
    providerRecipientName: "After You Dessert",
    identifierLabel: "Biller •••• 1104",
    emoji: "🍨",
    rememberEligible: true,
    amountThb: 265.0,
    amountUsd: 8.34,
    feeUsd: 0.49,
    ref: "BF-849174",
    time: "Yesterday, 19:15",
    createdAt: Date.now() - 86_400_000,
    status: "Paid",
    networkScope: "mainnet",
    walletAddress: DEMO_WALLET_SOL_PRIMARY,
    isSimulated: true,
    rawQr: DEMO_SAMPLE_QR,
  },
  {
    id: "demo_act_failed",
    matchKey: "biller:9012",
    kind: "pay",
    providerRecipientName: "Siam Gourmet Market",
    identifierLabel: "Quote expired · No funds sent",
    emoji: "⚠️",
    rememberEligible: false,
    amountThb: 320.0,
    amountUsd: 10.06,
    feeUsd: 0.58,
    ref: "BF-849155",
    time: "Yesterday, 17:04 · Failed",
    createdAt: Date.now() - 95_000_000,
    status: "Simulated",
    networkScope: "mainnet",
    walletAddress: DEMO_WALLET_SOL_PRIMARY,
    isSimulated: true,
    rawQr: DEMO_SAMPLE_QR,
  },
  {
    id: "demo_act_topup_1",
    matchKey: "topup:card",
    kind: "topup",
    providerRecipientName: "Added USDC (Card)",
    identifierLabel: "Coinbase Onramp",
    emoji: "💳",
    rememberEligible: false,
    amountThb: 0,
    amountUsd: 50.0,
    feeUsd: 1.22,
    ref: "TP-210488",
    time: "Dec 8, 16:05",
    createdAt: Date.now() - 120_000_000,
    status: "Deposited",
    networkScope: "mainnet",
    walletAddress: DEMO_WALLET_SOL_PRIMARY,
    isSimulated: true,
    rawQr: DEMO_SAMPLE_QR,
  },
  {
    id: "demo_act_3",
    matchKey: "promptpay:0092",
    kind: "pay",
    providerRecipientName: "BTS Skytrain",
    identifierLabel: "PromptPay •••• 0092",
    emoji: "🚇",
    rememberEligible: true,
    amountThb: 56.0,
    amountUsd: 1.84,
    feeUsd: 0.18,
    ref: "BF-849099",
    time: "Dec 7, 09:20",
    createdAt: Date.now() - 172_800_000,
    status: "Paid",
    networkScope: "mainnet",
    walletAddress: DEMO_WALLET_SOL_PRIMARY,
    isSimulated: true,
    rawQr: DEMO_SAMPLE_QR,
  },
];
