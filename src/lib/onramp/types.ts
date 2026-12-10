/**
 * Provider-agnostic, chain-agnostic Fiat-to-Stablecoin On-Ramp interface.
 *
 * Designed strictly for lightweight wallet top-up comparisons and sandbox checkout
 * previews — production purchases remain disabled.
 */

export type OnRampChain = "solana" | "base";
export type OnRampFiatCurrency = "USD" | "THB";
export type OnRampPaymentMethod = "CARD" | "APPLE_PAY" | "GOOGLE_PAY" | "BANK_TRANSFER";
export type OnRampCountry = "US" | "GB" | "SG" | "TH";

export interface OnRampQuoteRequest {
  fiatCurrency: OnRampFiatCurrency;
  fiatAmount: number;
  chain: OnRampChain;
  paymentMethod: OnRampPaymentMethod;
  country: OnRampCountry;
}

export interface NormalizedOnRampQuote {
  providerId: string;
  displayName: string;
  available: boolean;
  unavailableReason?: string;
  quoteSource: "LIVE_API_QUOTE" | "LIVE_ASSET_CONFIG_ESTIMATE";
  fiatCurrency: OnRampFiatCurrency;
  fiatAmount: number;
  chain: OnRampChain;
  paymentMethod: OnRampPaymentMethod;
  country: OnRampCountry;
  usdcReceived: number | null;
  providerFeeFiat: number | null;
  networkFeeFiat: number | null;
  effectiveFeePercent: number | null;
  minPurchaseLabel: string;
  thailandSupported: boolean;
  deliversToNonCustodialWallet: boolean;
  chargebackMoR: string;
  sandboxCheckoutSupported: boolean;
  caveats: string[];
}

export interface OnRampCheckoutRequest extends OnRampQuoteRequest {
  destinationAddress: string;
}

export interface OnRampCheckoutSession {
  providerId: string;
  displayName: string;
  mode: "SANDBOX_DEMO" | "HOSTED_PREVIEW_NO_PURCHASE";
  checkoutUrl: string;
  destinationAddress: string;
  chain: OnRampChain;
  sessionTokenIssued?: boolean;
  warning: string;
}

export interface OnRampAdapter {
  readonly id: string;
  readonly displayName: string;
  getQuote(req: OnRampQuoteRequest): Promise<NormalizedOnRampQuote>;
  createSandboxCheckout(req: OnRampCheckoutRequest): Promise<OnRampCheckoutSession>;
}
