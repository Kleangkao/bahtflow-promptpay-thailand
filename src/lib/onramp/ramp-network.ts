import type {
  NormalizedOnRampQuote,
  OnRampAdapter,
  OnRampCheckoutRequest,
  OnRampCheckoutSession,
  OnRampQuoteRequest,
} from "./types";

const RAMP_ASSETS_URL = "https://api.rampnetwork.com/api/host-api/v3/assets";

interface RampAsset {
  symbol: string;
  chain: string;
  price?: Record<string, number>;
  minPurchaseAmount?: number;
  networkFee?: number;
}

interface RampAssetsResponse {
  minFeeAmount?: number;
  minFeePercent?: number;
  maxFeePercent?: number;
  assets?: RampAsset[];
}

const cache = new Map<string, { expiresAt: number; data: RampAssetsResponse }>();

async function fetchRampAssets(fiatCurrency: "USD" | "THB"): Promise<RampAssetsResponse> {
  const hit = cache.get(fiatCurrency);
  if (hit && hit.expiresAt > Date.now()) return hit.data;

  const res = await fetch(`${RAMP_ASSETS_URL}?currencyCode=${fiatCurrency}`);
  if (!res.ok) throw new Error(`Ramp assets API returned HTTP ${res.status}`);
  const data = (await res.json()) as RampAssetsResponse;
  cache.set(fiatCurrency, { expiresAt: Date.now() + 5 * 60_000, data });
  return data;
}

export class RampNetworkOnRampAdapter implements OnRampAdapter {
  readonly id = "ramp-network";
  readonly displayName = "Ramp Network";

  async getQuote(req: OnRampQuoteRequest): Promise<NormalizedOnRampQuote> {
    const base: Omit<
      NormalizedOnRampQuote,
      | "available"
      | "unavailableReason"
      | "usdcReceived"
      | "providerFeeFiat"
      | "networkFeeFiat"
      | "effectiveFeePercent"
      | "minPurchaseLabel"
      | "caveats"
    > = {
      providerId: this.id,
      displayName: this.displayName,
      quoteSource: "LIVE_ASSET_CONFIG_ESTIMATE",
      fiatCurrency: req.fiatCurrency,
      fiatAmount: req.fiatAmount,
      chain: req.chain,
      paymentMethod: req.paymentMethod,
      country: req.country,
      thailandSupported: true,
      deliversToNonCustodialWallet: true,
      chargebackMoR: "Ramp Network (Merchant of Record)",
      sandboxCheckoutSupported: true,
    };

    const data = await fetchRampAssets(req.fiatCurrency);
    const targetChain = req.chain === "solana" ? "SOLANA" : "BASE";
    const asset = (data.assets ?? []).find(
      (a) => a.symbol === "USDC" && a.chain?.toUpperCase() === targetChain
    );

    if (!asset) {
      return {
        ...base,
        available: false,
        unavailableReason: `USDC on ${targetChain} not found in Ramp live assets for ${req.fiatCurrency}.`,
        minPurchaseLabel: "N/A",
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    const priceInFiat = asset.price?.[req.fiatCurrency] ?? (req.fiatCurrency === "THB" ? 34.0 : 1.0);
    const minPurchase = asset.minPurchaseAmount ?? (req.fiatCurrency === "THB" ? 231 : 6.79);
    const minPurchaseLabel =
      req.fiatCurrency === "THB"
        ? `฿${Math.ceil(minPurchase)} THB`
        : `$${minPurchase.toFixed(2)} USD`;

    if (req.fiatAmount < minPurchase) {
      return {
        ...base,
        available: false,
        unavailableReason: `Below Ramp Network minimum (${minPurchaseLabel}).`,
        minPurchaseLabel,
        usdcReceived: null,
        providerFeeFiat: null,
        networkFeeFiat: null,
        effectiveFeePercent: null,
        caveats: [],
      };
    }

    // Live asset config fee bounds: Bank transfer uses lower band (~0.99%-1.99%), Card/Apple/Google Pay uses upper band (~2.9%-3.9% with ~€2.49 floor).
    const minFeeFloor =
      data.minFeeAmount ?? (req.fiatCurrency === "THB" ? 90 : 2.65);
    const feeRate =
      req.paymentMethod === "BANK_TRANSFER"
        ? (data.minFeePercent ?? 0.99) / 100
        : (data.maxFeePercent ?? 3.9) / 100;
    const providerFee = Number(Math.max(req.fiatAmount * feeRate, minFeeFloor).toFixed(2));
    const networkFee = Number((asset.networkFee ?? (req.fiatCurrency === "THB" ? 0.4 : 0.02)).toFixed(2));
    const netFiat = Math.max(0, req.fiatAmount - providerFee - networkFee);
    const usdc = Number((netFiat / priceInFiat).toFixed(4));
    const effectivePct =
      req.fiatAmount > 0
        ? Number((((providerFee + networkFee) / req.fiatAmount) * 100).toFixed(2))
        : 0;

    return {
      ...base,
      available: true,
      minPurchaseLabel,
      usdcReceived: usdc,
      providerFeeFiat: providerFee,
      networkFeeFiat: networkFee,
      effectiveFeePercent: effectivePct,
      caveats: [
        "Estimated from Ramp's live /v3/assets pricing & fee bounds (exact quote POST requires a partner hostApiKey).",
        "Minimum fee floor (~€2.49 eq) penalizes small $20 top-ups; economics improve sharply at $100+.",
        "Supports Thailand (TH) & THB via Card / Apple Pay / Google Pay; Thai banks may still add offshore FX fees or decline crypto MCCs.",
      ],
    };
  }

  async createSandboxCheckout(req: OnRampCheckoutRequest): Promise<OnRampCheckoutSession> {
    const swapAsset = req.chain === "solana" ? "SOLANA_USDC" : "BASE_USDC";
    const params = new URLSearchParams({
      swapAsset,
      fiatCurrency: req.fiatCurrency,
      fiatValue: String(req.fiatAmount),
      userAddress: req.destinationAddress,
      hostAppName: "BahtFlow Sandbox Playground",
    });
    return {
      providerId: this.id,
      displayName: this.displayName,
      mode: "SANDBOX_DEMO",
      checkoutUrl: `https://app.dev.ramp-network.org/?${params.toString()}`,
      destinationAddress: req.destinationAddress,
      chain: req.chain,
      warning:
        "Opens Ramp Network's official Staging Sandbox (app.dev.ramp-network.org) pre-filled with your non-custodial wallet address. Note: staging requires a partner hostApiKey to complete checkout and currently enables BASE_USDC (SOLANA_USDC is prod-only).",
    };
  }
}
