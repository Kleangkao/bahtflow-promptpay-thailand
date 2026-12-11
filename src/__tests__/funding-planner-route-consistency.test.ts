import { describe, expect, it } from "vitest";
import { buildSmartFundingPlan, deriveRouteExecutionSummary } from "@/lib/payments/funding-planner";

describe("deriveRouteExecutionSummary", () => {
  it("keeps Candide Kora 0-SOL gas method, 0 SOL network fee, and USDC total consistent", () => {
    const plan = buildSmartFundingPlan({
      requiredSettlementAmount: 14.74,
      providerFeeUsd: 0.84,
      amountThb: 480,
      koraFeeEstimateUsd: 0.01,
      preferredRouteId: "kora-gasless-solana-usdc",
      solanaWallet: {
        address: "9xKpDemoSolanaAddress111111111111111111111111",
        solBalance: 0.85,
        usdcBalance: 142.5,
        usdtBalance: 24,
        assets: [],
      },
    });

    const summary = deriveRouteExecutionSummary({
      selectedRoute: plan.recommendedRoute,
      baseTotalUsd: 15.58,
      solBalance: 0.85,
      spendableUsdc: 142.5,
      shortfall: 0,
      estSolToConvert: 0,
      estSwapOutUsdc: 0,
    });

    expect(summary.usesDirectSol).toBe(false);
    expect(summary.gasMethodLabel).toBe("Candide Kora (0 SOL)");
    expect(summary.networkFeeSol).toBe(0);
    expect(summary.networkFeeUsdc).toBeGreaterThan(0);
    expect(summary.networkFeeLabel).toContain("0 SOL");
    expect(summary.networkFeeLabel).toContain("Kora");
    expect(summary.networkFeeLabel).not.toContain("Direct SOL");
    expect(summary.expectedRemainingSol).toBe(0.85);
    expect(summary.authorizedTotalUsd).toBe(15.58);
    expect(summary.expectedRemainingUsdc).toBeCloseTo(142.5 - 15.58, 2);
  });

  it("keeps Direct SOL gas method and 0.000005 SOL fee consistent when Direct USDC route is selected", () => {
    const plan = buildSmartFundingPlan({
      requiredSettlementAmount: 14.74,
      providerFeeUsd: 0.84,
      amountThb: 480,
      preferredRouteId: "direct-solana-usdc",
      solanaWallet: {
        address: "9xKpDemoSolanaAddress111111111111111111111111",
        solBalance: 0.85,
        usdcBalance: 142.5,
        usdtBalance: 24,
        assets: [],
      },
    });

    const summary = deriveRouteExecutionSummary({
      selectedRoute: plan.recommendedRoute,
      baseTotalUsd: 15.58,
      solBalance: 0.85,
      spendableUsdc: 142.5,
      shortfall: 0,
      estSolToConvert: 0,
      estSwapOutUsdc: 0,
    });

    expect(summary.usesDirectSol).toBe(true);
    expect(summary.gasMethodLabel).toBe("Direct SOL");
    expect(summary.networkFeeSol).toBe(0.000005);
    expect(summary.networkFeeUsdc).toBe(0);
    expect(summary.networkFeeLabel).toBe("0.000005 SOL");
    expect(summary.expectedRemainingSol).toBeCloseTo(0.85 - 0.000005, 6);
    expect(summary.authorizedTotalUsd).toBe(15.58);
  });
});
