import type {
  NormalizedOnRampQuote,
  OnRampAdapter,
  OnRampCheckoutRequest,
  OnRampCheckoutSession,
  OnRampQuoteRequest,
} from "./types";

const MERCURYO_RATES_URL = "https://api.mercuryo.io/v1.6/public/rates";

export class MercuryoOnRampAdapter implements OnRampAdapter {
  readonly id = "mercuryo";
  readonly displayName = "Mercuryo";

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
      minPurchaseLabel: req.fiatCurrency === "THB" ? "~฿700 THB" : "~$20 USD (€1 min fee)",
      thailandSupported: true,
      deliversToNonCustodialWallet: true,
      chargebackMoR: "Mercuryo (Merchant of Record)",
      sandboxCheckoutSupported: true,
    };

    if (req.paymentMethod === "BANK_TRANSFER") {
      return {
        ...base,
        available: false,
        unavailableReason: "Bank transfer is not quoted on Mercuryo's public card rates endpoint.",
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    const res = await fetch(MERCURYO_RATES_URL);
    const json = (await res.json()) as {
      data?: {
        buy?: { USDC?: Record<string, string> };
        sell?: { USDC?: Record<string, string> };
      };
      message?: string;
    };

    const buyRateStr = json.data?.buy?.USDC?.[req.fiatCurrency];
    if (!res.ok || !buyRateStr) {
      return {
        ...base,
        available: false,
        unavailableReason: json.message || `Mercuryo rates API returned HTTP ${res.status}.`,
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    const buyRate = Number.parseFloat(buyRateStr);
    const usdc = Number((req.fiatAmount / buyRate).toFixed(4));
    // Mercuryo's buy rate embeds its ~3.80% card fee + FX spread (USD buyRate ~1.0395 => 3.80% effective).
    const impliedMid = req.fiatCurrency === "USD" ? 1.0 : buyRate / 1.0411;
    const feeVal = Number(Math.max(0, req.fiatAmount - usdc * impliedMid).toFixed(2));
    const effectivePct =
      req.fiatAmount > 0 ? Number(((feeVal / req.fiatAmount) * 100).toFixed(2)) : 0;

    return {
      ...base,
      available: true,
      usdcReceived: usdc,
      providerFeeFiat: feeVal,
      networkFeeFiat: 0,
      effectiveFeePercent: effectivePct,
      caveats: [
        `Live /v1.6/public/rates buy rate: ${buyRate} ${req.fiatCurrency}/USDC (includes ~3.80% fee; hosted widget can reach ~5.5% / €1 min depending on card/region).`,
        "Supports Thailand (TH) & THB cards, Apple Pay, and Google Pay; sandbox widget requires partner widget_id + IP whitelisting.",
      ],
    };
  }

  async createSandboxCheckout(req: OnRampCheckoutRequest): Promise<OnRampCheckoutSession> {
    const params = new URLSearchParams({
      type: "buy",
      currency: "USDC",
      network: req.chain === "solana" ? "SOLANA" : "BASE",
      fiat_currency: req.fiatCurrency,
      fiat_amount: String(req.fiatAmount),
      address: req.destinationAddress,
    });
    return {
      providerId: this.id,
      displayName: this.displayName,
      mode: "SANDBOX_DEMO",
      checkoutUrl: `https://sandbox-exchange.mrcr.io/?${params.toString()}`,
      destinationAddress: req.destinationAddress,
      chain: req.chain,
      warning:
        "Opens Mercuryo's sandbox widget preview pre-filled with your non-custodial wallet address. Requires a partner widget_id for full sandbox test-card execution; do not enter real card details.",
    };
  }
}
