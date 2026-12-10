import type { ParsedPromptPayQr, PaymentMechanism } from "../promptpay";

export type ProviderMode =
  | "SIMULATED"
  | "GAIAN_SANDBOX_TESTNET"
  | "AEON_X402_UNSIGNED_ONLY";

/**
 * Strict two-stage payment lifecycle.
 * INVARIANT: `ONCHAIN_CONFIRMED` is NEVER treated as final payment success.
 * A payment is only complete once `MERCHANT_SETTLED` is independently confirmed
 * by the fiat settlement rail.
 */
export type PaymentStatus =
  | "QUOTED"
  | "USER_AUTHORIZED"
  | "ONCHAIN_CONFIRMED"
  | "MERCHANT_SETTLED"
  | "SETTLEMENT_AMBIGUOUS"
  | "MERCHANT_SETTLEMENT_FAILED"
  | "EXPIRED"
  | "REJECTED";

export interface NormalizedQuote {
  quoteId: string;
  providerId: string;
  providerMode: ProviderMode;
  isSimulated: boolean;
  createdAt: number;
  expiresAt: number;
  qrHash: string;
  fiatCurrency: "THB";
  fiatAmount: number;
  // Crypto leg (network-agnostic shape; Base USDC default for PoC)
  network: string; // CAIP-2 e.g. "eip155:8453"
  chainId: number;
  tokenSymbol: "USDC" | "USDT";
  tokenAddress: string;
  tokenDecimals: number;
  cryptoAmountAtomic: string;
  cryptoAmountFormatted: string;
  exchangeRateThbPerUsd: number;
  providerFeeUsd: number;
  providerFeeBps: number;
  estimatedNetworkFeeUsd: number;
  payToAddress: string;
  authorizationScheme:
    | "EIP3009_GASLESS"
    | "ERC20_APPROVE_FACILITATOR"
    | "ONCHAIN_DIRECT_TRANSFER";
  eip712Domain: {
    name: string;
    version: string;
    chainId: number;
    verifyingContract: string;
  };
  providerOrderId: string;
  isTestnet?: boolean;
  beneficiaryName?: string | null;
  minimumFeeUsd?: number;
}

export interface AuthorizationProof {
  from: string;
  to: string;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: string;
  signature: string;
  signedBy: "BROWSER_WALLET_EIP3009" | "SIMULATED_SIGNER";
}

export interface PaymentRecord {
  paymentId: string;
  idempotencyKey: string;
  quoteId: string;
  providerId: string;
  isSimulated: boolean;
  status: PaymentStatus;
  createdAt: number;
  updatedAt: number;
  fiatAmountThb: number;
  cryptoAmountFormatted: string;
  tokenSymbol: string;
  network: string;
  merchantLabel: string;
  paymentMechanism: PaymentMechanism;
  authorizationNonce: string;
  onChainTxHash: string | null;
  onChainConfirmedAt: number | null;
  merchantSettlementRef: string | null;
  merchantSettledAt: number | null;
  statusMessage: string;
  requiresManualReconciliation: boolean;
}

export interface QuoteRequest {
  parsedQr: ParsedPromptPayQr;
  amountThb: number;
  network?: string;
  chainId?: number;
  tokenSymbol?: "USDC" | "USDT";
  fromAddress?: string;
  payerEmail?: string;
}

export interface PaymentProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly mode: ProviderMode;
  readonly isSimulated: boolean;
  createQuote(req: QuoteRequest): Promise<NormalizedQuote>;
  executeSettlement(
    quote: NormalizedQuote,
    auth: AuthorizationProof,
    options?: { simulateOutcome?: "SETTLED" | "AMBIGUOUS" | "FAILED_AFTER_ONCHAIN" }
  ): Promise<{
    status: PaymentStatus;
    onChainTxHash: string | null;
    merchantSettlementRef: string | null;
    statusMessage: string;
    requiresManualReconciliation: boolean;
  }>;
}
