import type {
  NormalizedOnRampQuote,
  OnRampAdapter,
  OnRampCheckoutRequest,
  OnRampCheckoutSession,
  OnRampPaymentMethod,
  OnRampQuoteRequest,
} from "./types";

const CDP_HOST = "api.developer.coinbase.com";

function isCdpConfigured(): boolean {
  return Boolean(process.env.CDP_API_KEY_ID && process.env.CDP_API_KEY_SECRET);
}

async function cdpRequest<T>(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>
): Promise<{ status: number; data: T }> {
  const { generateJwt } = await import("@coinbase/cdp-sdk/auth");
  const jwt = await generateJwt({
    apiKeyId: process.env.CDP_API_KEY_ID!,
    apiKeySecret: process.env.CDP_API_KEY_SECRET!,
    requestMethod: method,
    requestHost: CDP_HOST,
    requestPath: path,
    expiresIn: 120,
  });

  const res = await fetch(`https://${CDP_HOST}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

function mapPaymentMethod(method: OnRampPaymentMethod): string | null {
  switch (method) {
    case "CARD":
      return "CARD";
    case "APPLE_PAY":
      return "APPLE_PAY";
    case "BANK_TRANSFER":
      return "ACH_BANK_ACCOUNT";
    case "GOOGLE_PAY":
      return null; // Not exposed in Coinbase Onramp buy/quote API
  }
}

export class CoinbaseOnRampAdapter implements OnRampAdapter {
  readonly id = "coinbase-onramp";
  readonly displayName = "Coinbase Onramp (CDP)";

  async getQuote(req: OnRampQuoteRequest): Promise<NormalizedOnRampQuote> {
    const base: Omit<
      NormalizedOnRampQuote,
      | "available"
      | "unavailableReason"
      | "usdcReceived"
      | "providerFeeFiat"
      | "networkFeeFiat"
      | "effectiveFeePercent"
      | "caveats"
    > = {
      providerId: this.id,
      displayName: this.displayName,
      quoteSource: "LIVE_API_QUOTE",
      fiatCurrency: req.fiatCurrency,
      fiatAmount: req.fiatAmount,
      chain: req.chain,
      paymentMethod: req.paymentMethod,
      country: req.country,
      minPurchaseLabel: "$2 USD",
      thailandSupported: false,
      deliversToNonCustodialWallet: true,
      chargebackMoR: "Coinbase (Merchant of Record)",
      sandboxCheckoutSupported: isCdpConfigured(),
    };

    if (!isCdpConfigured()) {
      return {
        ...base,
        available: false,
        unavailableReason: "CDP_API_KEY_ID / CDP_API_KEY_SECRET not configured on this server.",
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    if (req.country === "TH" || req.fiatCurrency === "THB") {
      return {
        ...base,
        available: false,
        unavailableReason:
          "Thailand (TH / THB) is not supported by Coinbase Onramp (verified live: payment_currencies = []).",
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [
          "Best suited for foreign travelers (US/GB/EU/SG/AU/CA) topping up before arrival or via a Coinbase account.",
        ],
      };
    }

    const mappedMethod = mapPaymentMethod(req.paymentMethod);
    if (!mappedMethod) {
      return {
        ...base,
        available: false,
        unavailableReason: "Google Pay is not exposed in Coinbase Onramp quote API.",
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    if (mappedMethod === "ACH_BANK_ACCOUNT" && req.country !== "US") {
      return {
        ...base,
        available: false,
        unavailableReason: "ACH bank transfer is US-only on Coinbase Onramp.",
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    const payload: Record<string, unknown> = {
      country: req.country,
      payment_method: mappedMethod,
      payment_currency: req.fiatCurrency,
      payment_amount: req.fiatAmount.toFixed(2),
      purchase_currency: "USDC",
      purchase_network: req.chain,
    };
    if (req.country === "US") payload.subdivision = "CA";

    const res = await cdpRequest<{
      purchase_amount?: { value: string; currency: string };
      payment_total?: { value: string; currency: string };
      coinbase_fee?: { value: string; currency: string };
      network_fee?: { value: string; currency: string };
      message?: string;
    }>("POST", "/onramp/v1/buy/quote", payload);

    if (res.status !== 200 || !res.data.purchase_amount) {
      return {
        ...base,
        available: false,
        unavailableReason:
          res.data?.message || `Coinbase Onramp returned HTTP ${res.status} for ${req.country}/${mappedMethod}.`,
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    const usdc = Number.parseFloat(res.data.purchase_amount.value);
    const cbFee = Number.parseFloat(res.data.coinbase_fee?.value ?? "0");
    const netFee = Number.parseFloat(res.data.network_fee?.value ?? "0");
    const totalFiat = Number.parseFloat(res.data.payment_total?.value ?? String(req.fiatAmount));
    const effectivePct = totalFiat > 0 ? Number((((cbFee + netFee) / totalFiat) * 100).toFixed(2)) : 0;

    return {
      ...base,
      available: true,
      usdcReceived: usdc,
      providerFeeFiat: cbFee,
      networkFeeFiat: netFee,
      effectiveFeePercent: effectivePct,
      caveats: [
        "0% network fee & no fixed minimum fee floor ($2 min).",
        "US Guest Checkout ($500/wk) is geo-restricted to US IPs; travelers on Thai IPs may need a Coinbase account.",
        "Quote does not guarantee card-issuer approval; credit cards may incur issuer foreign FX or cash-advance fees.",
      ],
    };
  }

  async createSandboxCheckout(req: OnRampCheckoutRequest): Promise<OnRampCheckoutSession> {
    if (!isCdpConfigured()) {
      throw new Error("CDP credentials are not configured on this server.");
    }
    const tokenRes = await cdpRequest<{ token?: string; message?: string }>(
      "POST",
      "/onramp/v1/token",
      {
        addresses: [
          {
            address: req.destinationAddress,
            blockchains: [req.chain],
          },
        ],
        assets: ["USDC"],
      }
    );
    if (tokenRes.status !== 200 || !tokenRes.data.token) {
      throw new Error(tokenRes.data?.message || "Failed to generate Coinbase Onramp session token.");
    }

    const params = new URLSearchParams({
      sessionToken: tokenRes.data.token,
      defaultAsset: "USDC",
      defaultNetwork: req.chain,
      presetFiatAmount: String(req.fiatAmount),
      fiatCurrency: req.fiatCurrency,
    });

    return {
      providerId: this.id,
      displayName: this.displayName,
      mode: "SANDBOX_DEMO",
      checkoutUrl: `https://pay-sandbox.coinbase.com/?${params.toString()}`,
      destinationAddress: req.destinationAddress,
      chain: req.chain,
      sessionTokenIssued: true,
      warning:
        "Opens Coinbase Onramp's official Sandbox (pay-sandbox.coinbase.com) with a live sessionToken bound to your non-custodial wallet. Test card: 4242 4242 4242 4242, any US phone + 000000 OTP. No real funds move.",
    };
  }

  async createHostedProdCheckout(
    req: OnRampCheckoutRequest & { partnerUserRef: string; redirectUrl?: string }
  ): Promise<OnRampCheckoutSession & { partnerUserRef: string }> {
    if (!isCdpConfigured()) {
      throw new Error("CDP credentials are not configured on this server.");
    }
    if (req.country === "TH" || req.fiatCurrency === "THB") {
      throw new Error("Thailand (TH / THB) cards are not supported on Coinbase Hosted Onramp.");
    }
    const tokenRes = await cdpRequest<{ token?: string; message?: string }>(
      "POST",
      "/onramp/v1/token",
      {
        addresses: [{ address: req.destinationAddress, blockchains: [req.chain] }],
        assets: ["USDC"],
      }
    );
    if (tokenRes.status !== 200 || !tokenRes.data.token) {
      throw new Error(tokenRes.data?.message || "Failed to generate Coinbase Onramp session token.");
    }

    const params = new URLSearchParams({
      sessionToken: tokenRes.data.token,
      defaultAsset: "USDC",
      defaultNetwork: req.chain,
      presetFiatAmount: String(req.fiatAmount),
      fiatCurrency: req.fiatCurrency,
      partnerUserRef: req.partnerUserRef,
    });
    if (req.redirectUrl) {
      params.set("redirectUrl", req.redirectUrl);
    }

    return {
      providerId: this.id,
      displayName: this.displayName,
      mode: "SANDBOX_DEMO",
      checkoutUrl: `https://pay.coinbase.com/buy/select-asset?${params.toString()}`,
      destinationAddress: req.destinationAddress,
      chain: req.chain,
      sessionTokenIssued: true,
      partnerUserRef: req.partnerUserRef,
      warning:
        "Redirects to Coinbase Hosted Onramp (pay.coinbase.com). Coinbase handles card collection and KYC as Merchant of Record.",
    };
  }
}
