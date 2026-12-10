import crypto from "crypto";
import type {
  AuthorizationProof,
  NormalizedQuote,
  PaymentProviderAdapter,
  PaymentStatus,
  QuoteRequest,
} from "./types";

/**
 * SECURITY INVARIANT:
 * Simulated quotes MUST NEVER reference a mainnet chainId (e.g. 8453 Base Mainnet)
 * or a real token contract address (e.g. Base USDC) in their EIP-712 domain,
 * so a browser wallet can NEVER be tricked into signing a valid real-token transfer
 * during simulated testing.
 */
export const SIMULATED_DEMO_CHAIN_ID = 0;
export const SIMULATED_NON_TRANSFERABLE_CONTRACT =
  "0x0000000000000000000000000000000000000000";
const SIMULATED_PAY_TO = "0x0000000000000000000000000000000000000001";

const QUOTE_TTL_MS = 90_000;
const REFERENCE_THB_PER_USD = 34.25;
const SIMULATED_FEE_BPS = 80; // 0.80%

export class SimulatedPromptPayProvider implements PaymentProviderAdapter {
  readonly id = "simulated-thb-rail";
  readonly displayName = "Simulated PromptPay Rail (Demo Only)";
  readonly mode = "SIMULATED" as const;
  readonly isSimulated = true;

  async createQuote(req: QuoteRequest): Promise<NormalizedQuote> {
    if (!req.parsedQr.validCrc) {
      throw new Error("Cannot quote a QR code with an invalid CRC16 checksum.");
    }
    if (!req.parsedQr.isThailandThb) {
      throw new Error("Only Thailand (TH / THB 764) PromptPay QR codes are supported.");
    }
    if (!Number.isFinite(req.amountThb) || req.amountThb <= 0) {
      throw new Error("THB amount must be greater than zero.");
    }
    if (req.amountThb > 50_000) {
      throw new Error("Amount exceeds prototype safety cap of 50,000 THB.");
    }

    const now = Date.now();
    const baseUsd = req.amountThb / REFERENCE_THB_PER_USD;
    const providerFeeUsd = Number(((baseUsd * SIMULATED_FEE_BPS) / 10_000).toFixed(4));
    const totalUsd = baseUsd + providerFeeUsd;
    const decimals = 6;
    const atomic = Math.ceil(totalUsd * 10 ** decimals).toString();
    const formatted = (Number(atomic) / 10 ** decimals).toFixed(2);
    const qrHash = crypto
      .createHash("sha256")
      .update(req.parsedQr.raw)
      .digest("hex")
      .slice(0, 16);

    return {
      quoteId: `sim_q_${crypto.randomBytes(8).toString("hex")}`,
      providerId: this.id,
      providerMode: this.mode,
      isSimulated: true,
      createdAt: now,
      expiresAt: now + QUOTE_TTL_MS,
      qrHash,
      fiatCurrency: "THB",
      fiatAmount: Number(req.amountThb.toFixed(2)),
      network: "simulated:demo",
      chainId: SIMULATED_DEMO_CHAIN_ID,
      tokenSymbol: req.tokenSymbol ?? "USDC",
      tokenAddress: SIMULATED_NON_TRANSFERABLE_CONTRACT,
      tokenDecimals: decimals,
      cryptoAmountAtomic: atomic,
      cryptoAmountFormatted: formatted,
      exchangeRateThbPerUsd: REFERENCE_THB_PER_USD,
      providerFeeUsd,
      providerFeeBps: SIMULATED_FEE_BPS,
      estimatedNetworkFeeUsd: 0,
      payToAddress: SIMULATED_PAY_TO,
      authorizationScheme: "EIP3009_GASLESS",
      eip712Domain: {
        name: "PromptPay Prototype SIMULATED DEMO (Non-Transferable)",
        version: "0",
        chainId: SIMULATED_DEMO_CHAIN_ID,
        verifyingContract: SIMULATED_NON_TRANSFERABLE_CONTRACT,
      },
      providerOrderId: `SIM-ORD-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
    };
  }

  async executeSettlement(
    quote: NormalizedQuote,
    auth: AuthorizationProof,
    options?: { simulateOutcome?: "SETTLED" | "AMBIGUOUS" | "FAILED_AFTER_ONCHAIN" }
  ): Promise<{
    status: PaymentStatus;
    onChainTxHash: string | null;
    merchantSettlementRef: string | null;
    statusMessage: string;
    requiresManualReconciliation: boolean;
  }> {
    if (Date.now() > quote.expiresAt) {
      return {
        status: "EXPIRED",
        onChainTxHash: null,
        merchantSettlementRef: null,
        statusMessage: "Quote expired before settlement could begin. No funds moved.",
        requiresManualReconciliation: false,
      };
    }

    if (
      auth.value !== quote.cryptoAmountAtomic ||
      auth.to.toLowerCase() !== quote.payToAddress.toLowerCase()
    ) {
      return {
        status: "REJECTED",
        onChainTxHash: null,
        merchantSettlementRef: null,
        statusMessage: "Authorization payload does not match quoted amount or payTo address.",
        requiresManualReconciliation: false,
      };
    }

    const outcome = options?.simulateOutcome ?? "SETTLED";
    const fakeTxHash = `0xsim_${crypto.randomBytes(28).toString("hex")}`;

    if (outcome === "AMBIGUOUS") {
      return {
        status: "SETTLEMENT_AMBIGUOUS",
        onChainTxHash: fakeTxHash,
        merchantSettlementRef: null,
        statusMessage:
          "SIMULATED: On-chain debit confirmed, but Thai PromptPay merchant settlement confirmation timed out. Payment is NOT marked successful until independently reconciled.",
        requiresManualReconciliation: true,
      };
    }

    if (outcome === "FAILED_AFTER_ONCHAIN") {
      return {
        status: "MERCHANT_SETTLEMENT_FAILED",
        onChainTxHash: fakeTxHash,
        merchantSettlementRef: null,
        statusMessage:
          "SIMULATED: On-chain debit confirmed, but Thai merchant QR payout was rejected by the local rail. Automatic refund / reversal required — do NOT show merchant success.",
        requiresManualReconciliation: true,
      };
    }

    return {
      status: "MERCHANT_SETTLED",
      onChainTxHash: fakeTxHash,
      merchantSettlementRef: `SIM-NITMX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
      statusMessage:
        "SIMULATED: Both Stage 1 (simulated on-chain debit) and Stage 2 (simulated merchant THB settlement) confirmed in demo mode. No real funds were moved.",
      requiresManualReconciliation: false,
    };
  }
}
