import { describe, expect, it } from "vitest";
import { CoinbaseOnRampAdapter } from "../lib/onramp/coinbase-onramp";
import { MercuryoOnRampAdapter } from "../lib/onramp/mercuryo";
import { RampNetworkOnRampAdapter } from "../lib/onramp/ramp-network";

describe("OnRampAdapter provider-agnostic behavior", () => {
  it("CoinbaseOnRampAdapter explicitly marks TH/THB unsupported without crashing", async () => {
    const cb = new CoinbaseOnRampAdapter();
    const res = await cb.getQuote({
      fiatCurrency: "THB",
      fiatAmount: 1700,
      chain: "solana",
      paymentMethod: "CARD",
      country: "TH",
    });
    expect(res.available).toBe(false);
    expect(res.thailandSupported).toBe(false);
    expect(res.deliversToNonCustodialWallet).toBe(true);
  });

  it("RampNetworkOnRampAdapter builds official sandbox checkout URL for non-custodial wallets", async () => {
    const ramp = new RampNetworkOnRampAdapter();
    const session = await ramp.createSandboxCheckout({
      fiatCurrency: "THB",
      fiatAmount: 1700,
      chain: "solana",
      paymentMethod: "CARD",
      country: "TH",
      destinationAddress: "45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF",
    });
    expect(session.mode).toBe("SANDBOX_DEMO");
    expect(session.checkoutUrl).toContain("https://app.dev.ramp-network.org/");
    expect(session.checkoutUrl).toContain("swapAsset=SOLANA_USDC");
    expect(session.checkoutUrl).toContain("userAddress=45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF");
  });

  it("MercuryoOnRampAdapter builds sandbox widget URL for non-custodial Base wallets", async () => {
    const merc = new MercuryoOnRampAdapter();
    const session = await merc.createSandboxCheckout({
      fiatCurrency: "USD",
      fiatAmount: 50,
      chain: "base",
      paymentMethod: "APPLE_PAY",
      country: "US",
      destinationAddress: "0x49Df1177F036d3FB39B8Fd5bA95efeFCA5f86799",
    });
    expect(session.mode).toBe("SANDBOX_DEMO");
    expect(session.checkoutUrl).toContain("https://sandbox-exchange.mrcr.io/");
    expect(session.checkoutUrl).toContain("network=BASE");
    expect(session.checkoutUrl).toContain("address=0x49Df1177F036d3FB39B8Fd5bA95efeFCA5f86799");
  });
});
