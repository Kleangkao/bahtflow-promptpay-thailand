import type { DFlowQuote, DiscoveredSolanaAsset } from "@/lib/dflow/swap-engine";
import { DFLOW_TOKENS } from "@/lib/dflow/swap-engine";

export type FundingChain = "solana" | "base" | "bsc" | "ethereum" | "arbitrum" | "polygon";

export type FundingRouteKind =
  | "direct-solana-usdc"
  | "kora-gasless-solana-usdc"
  | "direct-solana-usdt"
  | "kora-gasless-solana-usdt"
  | "dflow-swap-solana-usdc"
  | "direct-base-usdc"
  | "direct-bsc-usdt"
  | "cross-chain-bridge";

export interface NormalizedPaymentRoute {
  id: string;
  kind: FundingRouteKind;
  recommended: boolean;
  available: boolean;
  unavailableReason?: string;
  sourceChain: FundingChain;
  sourceChainLabel: string;
  sourceWalletAddress: string | null;
  sourceAssetSymbol: string;
  sourceAssetAddressOrMint: string;
  sourceAmountUi: number;
  destinationChain: "solana" | "base" | "bsc";
  destinationSettlementAsset: "USDC" | "USDT";
  destinationWalletOrDeposit: string | null;
  expectedOutputUsdcOrUsdt: number;
  minOutputUsdcOrUsdt: number;
  shortfallUsdc: number;
  networkFeeUsd: number;
  bridgeOrSwapFeeUsd: number;
  providerSettlementFeeUsd: number;
  totalEstimatedCostUsd: number;
  signaturesRequired: 1 | 2;
  gasAbstractionMode: "direct-native-gas" | "kora-0-sol-spl-gas" | "cross-chain-relayer";
  estimatedDurationLabel: string;
  quoteExpiresAtMs: number | null;
  routeSummary: string;
}

export interface SmartFundingPlannerInput {
  requiredSettlementAmount: number;
  providerFeeUsd: number;
  amountThb: number;
  solanaWallet?: {
    address: string;
    solBalance: number;
    usdcBalance: number;
    usdtBalance: number;
    assets: DiscoveredSolanaAsset[];
  } | null;
  evmWallet?: {
    address: string;
    baseUsdcBalance?: number;
    bscUsdtBalance?: number;
    ethBalanceBase?: number;
    bnbBalanceBsc?: number;
  } | null;
  dflowQuotesByMint?: Record<string, DFlowQuote>;
  koraFeeEstimateUsd?: number;
  preferredRouteId?: string | null;
  autoConvertEnabled?: boolean;
  nowMs?: number;
}

export interface SmartFundingPlan {
  recommendedRoute: NormalizedPaymentRoute | null;
  routes: NormalizedPaymentRoute[];
  fundable: boolean;
  shortfallUsd: number;
  summaryReason: string;
}

const MIN_SOL_FOR_DIRECT_TX = 0.0025; // matches backend prepareDirectMainnetUsdcTransfer (2_500_000 lamports)
const DEFAULT_SOL_TX_FEE_USD = 0.001;
const DEFAULT_KORA_FEE_USD = 0.005;

export function buildSmartFundingPlan(input: SmartFundingPlannerInput): SmartFundingPlan {
  const now = input.nowMs ?? Date.now();
  const required = Math.max(0, input.requiredSettlementAmount);
  const koraFeeUsd = input.koraFeeEstimateUsd ?? DEFAULT_KORA_FEE_USD;
  const routes: NormalizedPaymentRoute[] = [];

  const sol = input.solanaWallet;
  if (sol) {
    const hasEnoughUsdc = sol.usdcBalance >= required;
    const hasSolGas = sol.solBalance >= MIN_SOL_FOR_DIRECT_TX;
    const hasUsdcPlusKoraFee = sol.usdcBalance >= required + koraFeeUsd;

    if (hasEnoughUsdc) {
      if (hasSolGas) {
        routes.push({
          id: "direct-solana-usdc",
          kind: "direct-solana-usdc",
          recommended: false,
          available: true,
          sourceChain: "solana",
          sourceChainLabel: "Solana",
          sourceWalletAddress: sol.address,
          sourceAssetSymbol: "USDC",
          sourceAssetAddressOrMint: DFLOW_TOKENS.USDC.mint,
          sourceAmountUi: required,
          destinationChain: "solana",
          destinationSettlementAsset: "USDC",
          destinationWalletOrDeposit: null,
          expectedOutputUsdcOrUsdt: required,
          minOutputUsdcOrUsdt: required,
          shortfallUsdc: 0,
          networkFeeUsd: DEFAULT_SOL_TX_FEE_USD,
          bridgeOrSwapFeeUsd: 0,
          providerSettlementFeeUsd: input.providerFeeUsd,
          totalEstimatedCostUsd: Number((required + DEFAULT_SOL_TX_FEE_USD).toFixed(4)),
          signaturesRequired: 1,
          gasAbstractionMode: "direct-native-gas",
          estimatedDurationLabel: "~10 sec",
          quoteExpiresAtMs: null,
          routeSummary: "Direct USDC transfer on Solana",
        });
      }

      routes.push({
        id: "kora-gasless-solana-usdc",
        kind: "kora-gasless-solana-usdc",
        recommended: false,
        available: hasUsdcPlusKoraFee,
        unavailableReason: hasUsdcPlusKoraFee
          ? undefined
          : `Needs ~${(required + koraFeeUsd).toFixed(3)} USDC to cover 0-SOL gas fee.`,
        sourceChain: "solana",
        sourceChainLabel: "Solana (0-SOL Gasless)",
        sourceWalletAddress: sol.address,
        sourceAssetSymbol: "USDC",
        sourceAssetAddressOrMint: DFLOW_TOKENS.USDC.mint,
        sourceAmountUi: Number((required + koraFeeUsd).toFixed(6)),
        destinationChain: "solana",
        destinationSettlementAsset: "USDC",
        destinationWalletOrDeposit: null,
        expectedOutputUsdcOrUsdt: required,
        minOutputUsdcOrUsdt: required,
        shortfallUsdc: 0,
        networkFeeUsd: koraFeeUsd,
        bridgeOrSwapFeeUsd: 0,
        providerSettlementFeeUsd: input.providerFeeUsd,
        totalEstimatedCostUsd: Number((required + koraFeeUsd).toFixed(4)),
        signaturesRequired: 1,
        gasAbstractionMode: "kora-0-sol-spl-gas",
        estimatedDurationLabel: "~10 sec",
        quoteExpiresAtMs: null,
        routeSummary: "Pay gas in USDC via Kora (0 SOL needed)",
      });
    }

    // Direct Solana USDT (verified supported by Gaian Production routeId 5 & Kora Mainnet)
    if (sol.usdtBalance >= required) {
      const hasUsdtPlusKora = sol.usdtBalance >= required + koraFeeUsd;
      if (hasSolGas) {
        routes.push({
          id: "direct-solana-usdt",
          kind: "direct-solana-usdt",
          recommended: false,
          available: true,
          sourceChain: "solana",
          sourceChainLabel: "Solana",
          sourceWalletAddress: sol.address,
          sourceAssetSymbol: "USDT",
          sourceAssetAddressOrMint: DFLOW_TOKENS.USDT.mint,
          sourceAmountUi: required,
          destinationChain: "solana",
          destinationSettlementAsset: "USDT",
          destinationWalletOrDeposit: null,
          expectedOutputUsdcOrUsdt: required,
          minOutputUsdcOrUsdt: required,
          shortfallUsdc: 0,
          networkFeeUsd: DEFAULT_SOL_TX_FEE_USD,
          bridgeOrSwapFeeUsd: 0,
          providerSettlementFeeUsd: input.providerFeeUsd,
          totalEstimatedCostUsd: Number((required + DEFAULT_SOL_TX_FEE_USD).toFixed(4)),
          signaturesRequired: 1,
          gasAbstractionMode: "direct-native-gas",
          estimatedDurationLabel: "~10 sec",
          quoteExpiresAtMs: null,
          routeSummary: "Direct USDT transfer on Solana (no swap needed)",
        });
      }
      routes.push({
        id: "kora-gasless-solana-usdt",
        kind: "kora-gasless-solana-usdt",
        recommended: false,
        available: hasUsdtPlusKora,
        unavailableReason: hasUsdtPlusKora
          ? undefined
          : `Needs ~${(required + koraFeeUsd).toFixed(3)} USDT to cover 0-SOL gas fee.`,
        sourceChain: "solana",
        sourceChainLabel: "Solana (0-SOL Gasless)",
        sourceWalletAddress: sol.address,
        sourceAssetSymbol: "USDT",
        sourceAssetAddressOrMint: DFLOW_TOKENS.USDT.mint,
        sourceAmountUi: Number((required + koraFeeUsd).toFixed(6)),
        destinationChain: "solana",
        destinationSettlementAsset: "USDT",
        destinationWalletOrDeposit: null,
        expectedOutputUsdcOrUsdt: required,
        minOutputUsdcOrUsdt: required,
        shortfallUsdc: 0,
        networkFeeUsd: koraFeeUsd,
        bridgeOrSwapFeeUsd: 0,
        providerSettlementFeeUsd: input.providerFeeUsd,
        totalEstimatedCostUsd: Number((required + koraFeeUsd).toFixed(4)),
        signaturesRequired: 1,
        gasAbstractionMode: "kora-0-sol-spl-gas",
        estimatedDurationLabel: "~10 sec",
        quoteExpiresAtMs: null,
        routeSummary: "Pay gas in USDT via Kora (0 SOL needed)",
      });
    }

    // Shortfall conversion via DFlow for eligible, non-frozen, liquid assets
    const autoConvertAllowed = input.autoConvertEnabled ?? true;
    const shortfall = Math.max(0, Number((required - sol.usdcBalance).toFixed(6)));
    if (shortfall > 0 && autoConvertAllowed) {
      const convertible = sol.assets.filter(
        (a) =>
          a.mint !== DFLOW_TOKENS.USDC.mint &&
          !a.isFrozen &&
          a.eligible &&
          a.balanceUi > 0 &&
          (a.estimatedUsdcValue ?? 0) >= shortfall
      );

      for (const asset of convertible) {
        const quote = input.dflowQuotesByMint?.[asset.mint];
        const expectedOut = quote ? quote.estimatedUsdc : shortfall;
        const minOut = quote ? quote.minExpectedUsdc : shortfall;
        const expired = quote ? now - quote.quotedAtMs > 45_000 : false;
        const canCover = !expired && minOut >= shortfall;
        const swapCostEst = quote ? Math.max(0, quote.estimatedUsdc - quote.minExpectedUsdc) : 0;

        routes.push({
          id: `dflow-swap-${asset.mint}`,
          kind: "dflow-swap-solana-usdc",
          recommended: false,
          available: Boolean(asset.eligible && (!quote || canCover) && sol.solBalance >= 0.0005),
          unavailableReason:
            sol.solBalance < 0.0005
              ? "DFlow swap requires a small amount of SOL (~0.001 SOL) for transaction fees."
              : expired
                ? "Swap quote expired — refresh to continue."
                : quote && !canCover
                  ? "Swap minimum output is below required USDC shortfall."
                  : undefined,
          sourceChain: "solana",
          sourceChainLabel: "Solana",
          sourceWalletAddress: sol.address,
          sourceAssetSymbol: asset.symbol,
          sourceAssetAddressOrMint: asset.mint,
          sourceAmountUi: quote ? quote.inputAmountUi : asset.balanceUi,
          destinationChain: "solana",
          destinationSettlementAsset: "USDC",
          destinationWalletOrDeposit: null,
          expectedOutputUsdcOrUsdt: Number((sol.usdcBalance + expectedOut).toFixed(4)),
          minOutputUsdcOrUsdt: Number((sol.usdcBalance + minOut).toFixed(4)),
          shortfallUsdc: shortfall,
          networkFeeUsd: DEFAULT_SOL_TX_FEE_USD * 2,
          bridgeOrSwapFeeUsd: Number(swapCostEst.toFixed(4)),
          providerSettlementFeeUsd: input.providerFeeUsd,
          totalEstimatedCostUsd: Number((required + DEFAULT_SOL_TX_FEE_USD * 2 + swapCostEst).toFixed(4)),
          signaturesRequired: 2,
          gasAbstractionMode: "direct-native-gas",
          estimatedDurationLabel: "~20 sec",
          quoteExpiresAtMs: quote ? quote.quotedAtMs + 45_000 : null,
          routeSummary: `Convert ${shortfall.toFixed(2)} USDC shortfall from ${asset.symbol} via DFlow, then pay`,
        });
      }
    }
  }

  // Workstream 05 direct Gaian EVM routes (verified live on Gaian Production: Base USDC & BSC USDT)
  const evm = input.evmWallet;
  if (evm) {
    if ((evm.baseUsdcBalance ?? 0) >= required) {
      const hasBaseGas = (evm.ethBalanceBase ?? 0) >= 0.00005;
      routes.push({
        id: "direct-base-usdc",
        kind: "direct-base-usdc",
        recommended: false,
        available: hasBaseGas,
        unavailableReason: hasBaseGas ? undefined : "Needs small ETH on Base for gas (~$0.01).",
        sourceChain: "base",
        sourceChainLabel: "Base",
        sourceWalletAddress: evm.address,
        sourceAssetSymbol: "USDC",
        sourceAssetAddressOrMint: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        sourceAmountUi: required,
        destinationChain: "base",
        destinationSettlementAsset: "USDC",
        destinationWalletOrDeposit: null,
        expectedOutputUsdcOrUsdt: required,
        minOutputUsdcOrUsdt: required,
        shortfallUsdc: 0,
        networkFeeUsd: 0.01,
        bridgeOrSwapFeeUsd: 0,
        providerSettlementFeeUsd: input.providerFeeUsd,
        totalEstimatedCostUsd: Number((required + 0.01).toFixed(4)),
        signaturesRequired: 1,
        gasAbstractionMode: "direct-native-gas",
        estimatedDurationLabel: "~10 sec",
        quoteExpiresAtMs: null,
        routeSummary: "Direct USDC settlement on Base (no bridge needed)",
      });
    }

    if ((evm.bscUsdtBalance ?? 0) >= required) {
      const hasBnbGas = (evm.bnbBalanceBsc ?? 0) >= 0.0002;
      routes.push({
        id: "direct-bsc-usdt",
        kind: "direct-bsc-usdt",
        recommended: false,
        available: hasBnbGas,
        unavailableReason: hasBnbGas ? undefined : "Needs small BNB on BNB Chain for gas.",
        sourceChain: "bsc",
        sourceChainLabel: "BNB Chain",
        sourceWalletAddress: evm.address,
        sourceAssetSymbol: "USDT",
        sourceAssetAddressOrMint: "0x55d398326f99059fF775485246999027B3197955",
        sourceAmountUi: required,
        destinationChain: "bsc",
        destinationSettlementAsset: "USDT",
        destinationWalletOrDeposit: null,
        expectedOutputUsdcOrUsdt: required,
        minOutputUsdcOrUsdt: required,
        shortfallUsdc: 0,
        networkFeeUsd: 0.03,
        bridgeOrSwapFeeUsd: 0,
        providerSettlementFeeUsd: input.providerFeeUsd,
        totalEstimatedCostUsd: Number((required + 0.03).toFixed(4)),
        signaturesRequired: 1,
        gasAbstractionMode: "direct-native-gas",
        estimatedDurationLabel: "~15 sec",
        quoteExpiresAtMs: null,
        routeSummary: "Direct USDT settlement on BNB Chain (no bridge needed)",
      });
    }
  }

  // Rank routes: direct 1-sig available first -> Kora 0-SOL available -> direct EVM -> DFlow swap
  const priorityRank = (r: NormalizedPaymentRoute): number => {
    if (!r.available) return 100;
    switch (r.kind) {
      case "direct-solana-usdc":
        return 1;
      case "kora-gasless-solana-usdc":
        return 2;
      case "direct-solana-usdt":
        return 3;
      case "kora-gasless-solana-usdt":
        return 4;
      case "direct-base-usdc":
        return 5;
      case "direct-bsc-usdt":
        return 6;
      case "dflow-swap-solana-usdc":
        return 7;
      case "cross-chain-bridge":
        return 8;
    }
  };

  routes.sort((a, b) => priorityRank(a) - priorityRank(b));

  const recommended =
    (input.preferredRouteId
      ? routes.find((r) => r.id === input.preferredRouteId && r.available)
      : undefined) ??
    routes.find((r) => r.available) ??
    null;

  if (recommended) {
    recommended.recommended = true;
  }

  const shortfallUsd = sol ? Math.max(0, Number((required - sol.usdcBalance).toFixed(2))) : required;

  return {
    recommendedRoute: recommended,
    routes,
    fundable: Boolean(recommended),
    shortfallUsd,
    summaryReason: recommended
      ? recommended.routeSummary
      : routes[0]?.unavailableReason ||
        `Add at least $${shortfallUsd.toFixed(2)} USDC or connect a funded wallet to pay.`,
  };
}

export interface RouteExecutionSummary {
  usesDirectSol: boolean;
  gasMethodLabel: string;
  networkFeeSol: number;
  networkFeeUsdc: number;
  networkFeeLabel: string;
  authorizedTotalUsd: number;
  expectedRemainingSol: number;
  expectedRemainingUsdc: number;
}

/**
 * Derive consistent review, execution, receipt, and remaining-balance values
 * from the selected payment route so UI breakdown, confirmation, and receipt never diverge.
 */
export function deriveRouteExecutionSummary(params: {
  selectedRoute: NormalizedPaymentRoute | null | undefined;
  baseTotalUsd: number;
  solBalance: number;
  spendableUsdc: number;
  shortfall: number;
  estSolToConvert: number;
  estSwapOutUsdc: number;
  shortfallSwapFeeSol?: number;
}): RouteExecutionSummary {
  const {
    selectedRoute,
    baseTotalUsd,
    solBalance,
    spendableUsdc,
    shortfall,
    estSolToConvert,
    estSwapOutUsdc,
    shortfallSwapFeeSol = 0,
  } = params;

  const isKoraGasless = selectedRoute?.gasAbstractionMode === "kora-0-sol-spl-gas";
  const usesDirectSol = !isKoraGasless;

  const gasMethodLabel = isKoraGasless ? "Candide Kora (0 SOL)" : "Direct SOL";
  const networkFeeSol = isKoraGasless
    ? 0
    : 0.000005 + (shortfall > 0 ? shortfallSwapFeeSol : 0);
  const networkFeeUsdc = isKoraGasless
    ? Number((selectedRoute?.networkFeeUsd ?? 0.01).toFixed(4))
    : 0;
  const networkFeeLabel = isKoraGasless
    ? `0 SOL (~$${networkFeeUsdc.toFixed(2)} USDC via Kora)`
    : `${networkFeeSol.toFixed(6)} SOL`;

  const authorizedTotalUsd = selectedRoute
    ? Number(Math.max(baseTotalUsd, selectedRoute.totalEstimatedCostUsd).toFixed(2))
    : Number(baseTotalUsd.toFixed(2));

  const solConverted = shortfall > 0 ? estSolToConvert : 0;
  const expectedRemainingSol = Math.max(0, solBalance - solConverted - networkFeeSol);
  const expectedRemainingUsdc = Math.max(
    0,
    spendableUsdc + (shortfall > 0 ? estSwapOutUsdc : 0) - authorizedTotalUsd
  );

  return {
    usesDirectSol,
    gasMethodLabel,
    networkFeeSol,
    networkFeeUsdc,
    networkFeeLabel,
    authorizedTotalUsd,
    expectedRemainingSol,
    expectedRemainingUsdc,
  };
}
