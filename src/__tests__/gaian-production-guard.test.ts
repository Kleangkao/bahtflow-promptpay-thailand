import { describe, expect, it } from "vitest";
import {
  assertProductionPaymentAuthorized,
  getProductionReadinessStatus,
} from "@/lib/providers/gaian-production";

describe("Gaian Production Adapter Kill-Switch & Pilot Caps", () => {
  it("blocks production payments by default when kill-switch is off", () => {
    const status = getProductionReadinessStatus({});
    expect(status.productionEnabled).toBe(false);
    expect(status.blockers.length).toBeGreaterThanOrEqual(2);

    expect(() => assertProductionPaymentAuthorized(50, {})).toThrow(/kill-switch/i);
  });

  it("blocks production payments when Gaian production keys are missing", () => {
    expect(() =>
      assertProductionPaymentAuthorized(50, { PRODUCTION_PAYMENTS_ENABLED: "true" })
    ).toThrow(/credentials .* missing/i);
  });

  it("allows any positive THB amount to reach provider quote and enforces optional PRODUCTION_MAX_THB", () => {
    const prodEnv = {
      PRODUCTION_PAYMENTS_ENABLED: "true",
      GAIAN_PROD_API_KEY: "gk_live_test",
      GAIAN_PROD_API_SECRET: "gs_live_test",
      PRODUCTION_MAX_THB: "500",
    };

    expect(() => assertProductionPaymentAuthorized(0, prodEnv)).toThrow(/positive THB/i);
    expect(() => assertProductionPaymentAuthorized(25, prodEnv)).not.toThrow();
    expect(() => assertProductionPaymentAuthorized(600, prodEnv)).toThrow(/exceeds the configured per-payment limit/i);
    expect(() => assertProductionPaymentAuthorized(120, prodEnv)).not.toThrow();
  });
});
