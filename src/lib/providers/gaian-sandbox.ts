import crypto from "crypto";
import { GaianClient } from "@gaian-network/sdk";
import type {
  AuthorizationProof,
  NormalizedQuote,
  PaymentProviderAdapter,
  PaymentStatus,
  QuoteRequest,
} from "./types";

/**
 * SECURITY INVARIANT:
 * This adapter is HARD-LOCKED to Gaian's SANDBOX environment (`https://sandbox.gaian.network`).
 * Production settlement and mainnet transactions are explicitly disabled until commercial,
 * eligibility, and refund requirements are confirmed.
 */
const GAIAN_SANDBOX_ENVIRONMENT = "sandbox" as const;

export interface GaianRouteCapability {
  chainId: number;
  chainKey: "solana" | "base" | "polygon" | "ethereum" | "stellar";
  label: string;
  testnetNetwork: string;
  tokens: Array<"USDC" | "USDT">;
  sandboxVerified: boolean;
  notes: string;
}

export const GAIAN_SANDBOX_ROUTES: GaianRouteCapability[] = [
  {
    chainId: 101,
    chainKey: "solana",
    label: "Solana Devnet",
    testnetNetwork: "solana:devnet",
    tokens: ["USDC"],
    sandboxVerified: true,
    notes: "First verified route (Tag 30 & Tag 29 completed in sandbox). Deposit USDC ATA pre-initialized.",
  },
  {
    chainId: 8453,
    chainKey: "base",
    label: "Base Sepolia",
    testnetNetwork: "eip155:84532",
    tokens: ["USDC"],
    sandboxVerified: false,
    notes: "Quotes & orders succeed, but Gaian sandbox verifyOrder currently returns 'tx not found' on Base Sepolia.",
  },
  {
    chainId: 137,
    chainKey: "polygon",
    label: "Polygon Amoy",
    testnetNetwork: "eip155:80002",
    tokens: ["USDC"],
    sandboxVerified: false,
    notes: "Quotes & orders verified in sandbox; on-chain settlement not yet completed.",
  },
];

// Default sandbox user provisioned during validation (holds approved synthetic sandbox KYC).
const DEFAULT_SANDBOX_USER_ID =
  process.env.GAIAN_SANDBOX_USER_ID || "e6ce5335-eaec-4737-8e25-7b151c1db44b";
const DEFAULT_SANDBOX_SOLANA_WALLET =
  process.env.GAIAN_SANDBOX_SOLANA_WALLET || "DLaSij4v57tMauRWiGDR6sHmvuBhVT3EVpC9ESTRNiUG";
const DEFAULT_SANDBOX_EVM_WALLET =
  process.env.GAIAN_SANDBOX_EVM_WALLET || "0x49Df1177F036d3FB39B8Fd5bA95efeFCA5f86799";

export function isGaianSandboxConfigured(): boolean {
  return Boolean(process.env.GAIAN_API_KEY && process.env.GAIAN_API_SECRET);
}

function createSandboxClient(): GaianClient {
  const apiKey = process.env.GAIAN_API_KEY;
  const secretKey = process.env.GAIAN_API_SECRET;
  if (!apiKey || !secretKey) {
    throw new Error(
      "Gaian Sandbox API credentials are not configured on this server (GAIAN_API_KEY / GAIAN_API_SECRET)."
    );
  }
  return new GaianClient({
    apiKey,
    secretKey,
    environment: GAIAN_SANDBOX_ENVIRONMENT,
  });
}

function mapGaianStatusToPaymentStatus(statusCode: number): PaymentStatus {
  switch (statusCode) {
    case 10:
      return "MERCHANT_SETTLED";
    case 20:
      return "MERCHANT_SETTLEMENT_FAILED";
    case 21:
      return "REJECTED";
    case 22:
      return "EXPIRED";
    case 2:
    case 3:
    case 4:
      return "ONCHAIN_CONFIRMED";
    case 0:
    case 1:
    default:
      return "QUOTED";
  }
}

export class GaianSandboxProvider implements PaymentProviderAdapter {
  readonly id = "gaian-sandbox-thb";
  readonly displayName = "Gaian Network Sandbox (Testnet Only)";
  readonly mode = "GAIAN_SANDBOX_TESTNET" as const;
  readonly isSimulated = false; // Real sandbox API, strictly testnet-only

  async parseQr(qrString: string, country?: string) {
    const client = createSandboxClient();
    const res = await client.parseQr(country ? { qrString, country } : { qrString });
    return res.data;
  }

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

    const client = createSandboxClient();
    const chainId = req.chainId ?? 101; // Solana Devnet default (first verified route)
    const tokenSymbol = req.tokenSymbol ?? "USDC";
    const route = GAIAN_SANDBOX_ROUTES.find((r) => r.chainId === chainId);
    const fromAddress =
      req.fromAddress ||
      (chainId === 101 ? DEFAULT_SANDBOX_SOLANA_WALLET : DEFAULT_SANDBOX_EVM_WALLET);

    // Call POST /api/v2/quote with explicit fromAddress so multi-wallet users route cleanly
    // across Solana and EVM chains.
    const raw = (await (client as unknown as {
      execute: (opts: {
        method: string;
        endpoint: string;
        params?: Record<string, unknown>;
      }) => Promise<{ data: Record<string, unknown> }>;
    }).execute({
      method: "POST",
      endpoint: "/api/v2/quote",
      params: {
        qrString: req.parsedQr.raw,
        amount: req.amountThb,
        chainId,
        settlementCurrency: tokenSymbol,
        userId: DEFAULT_SANDBOX_USER_ID,
        fromAddress,
      },
    })) as {
      data: {
        quoteId: string;
        fiatAmount: number;
        settlementAmount: string;
        settlementBaseUsd: string;
        settlementCurrency: "USDC" | "USDT";
        chainId: number;
        exchangeRate: string;
        protocolFeeUsd: string;
        minimumFeeUsd: string;
        expiresAt: string;
        qrInfo?: { beneficiaryName?: string | null };
      };
    };

    const q = raw.data;
    const now = Date.now();
    const expiresAt = Date.parse(q.expiresAt) || now + 120_000;
    const baseUsd = Number.parseFloat(q.settlementBaseUsd) || 0;
    const protocolFeeUsd = Number.parseFloat(q.protocolFeeUsd) || 0;
    const minimumFeeUsd = Number.parseFloat(q.minimumFeeUsd) || 0;
    const totalFeeUsd = Number((protocolFeeUsd + minimumFeeUsd).toFixed(6));
    const providerFeeBps = baseUsd > 0 ? Math.round((totalFeeUsd / baseUsd) * 10_000) : 0;
    const decimals = 6;
    const atomic = Math.round(Number.parseFloat(q.settlementAmount) * 10 ** decimals).toString();
    const qrHash = crypto
      .createHash("sha256")
      .update(req.parsedQr.raw)
      .digest("hex")
      .slice(0, 16);

    return {
      quoteId: q.quoteId,
      providerId: this.id,
      providerMode: this.mode,
      isSimulated: false,
      isTestnet: true,
      createdAt: now,
      expiresAt,
      qrHash,
      fiatCurrency: "THB",
      fiatAmount: q.fiatAmount,
      network: route?.testnetNetwork ?? `chain:${chainId}`,
      chainId,
      tokenSymbol: q.settlementCurrency,
      tokenAddress:
        chainId === 101
          ? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
          : "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      tokenDecimals: decimals,
      cryptoAmountAtomic: atomic,
      cryptoAmountFormatted: q.settlementAmount,
      exchangeRateThbPerUsd: Number.parseFloat(q.exchangeRate),
      providerFeeUsd: totalFeeUsd,
      providerFeeBps,
      estimatedNetworkFeeUsd: chainId === 101 ? 0.001 : 0.003,
      payToAddress: "", // Returned on placeOrder
      authorizationScheme: "ONCHAIN_DIRECT_TRANSFER",
      eip712Domain: {
        name: "Gaian Sandbox Testnet Direct Transfer",
        version: "2",
        chainId: chainId === 8453 ? 84532 : chainId,
        verifyingContract: "0x0000000000000000000000000000000000000000",
      },
      providerOrderId: q.quoteId,
      beneficiaryName: q.qrInfo?.beneficiaryName ?? null,
      minimumFeeUsd,
    };
  }

  async placeOrder(quoteId: string) {
    const client = createSandboxClient();
    const res = await client.placeOrder({ quoteId });
    return res.data;
  }

  async verifyOrder(orderId: string, transactionHash: string) {
    const client = createSandboxClient();
    const res = await client.verifyOrder({ orderId, transactionHash });
    return res.data;
  }

  async getOrderStatus(orderId: string) {
    const client = createSandboxClient();
    const res = await client.getOrderStatus({ orderId });
    const data = res.data;
    return {
      ...data,
      normalizedStatus: mapGaianStatusToPaymentStatus(data?.status ?? 0),
    };
  }

  async executeSettlement(
    quote: NormalizedQuote,
    auth: AuthorizationProof
  ): Promise<{
    status: PaymentStatus;
    onChainTxHash: string | null;
    merchantSettlementRef: string | null;
    statusMessage: string;
    requiresManualReconciliation: boolean;
  }> {
    // For on-chain direct transfer providers, auth.signature carries the broadcasted testnet txHash.
    const txHash = auth.signature;
    const verify = await this.verifyOrder(quote.providerOrderId, txHash);
    if (!verify || verify.status === 2) {
      return {
        status: "MERCHANT_SETTLEMENT_FAILED",
        onChainTxHash: txHash,
        merchantSettlementRef: null,
        statusMessage: verify?.message || "Gaian sandbox transaction verification failed.",
        requiresManualReconciliation: true,
      };
    }
    if (verify.status === 0) {
      return {
        status: "SETTLEMENT_AMBIGUOUS",
        onChainTxHash: txHash,
        merchantSettlementRef: null,
        statusMessage: verify.message || "Transaction pending on-chain indexing; retry verification.",
        requiresManualReconciliation: false,
      };
    }
    const status = await this.getOrderStatus(quote.providerOrderId);
    return {
      status: status.normalizedStatus,
      onChainTxHash: txHash,
      merchantSettlementRef: status.orderId ?? quote.providerOrderId,
      statusMessage: `Gaian Sandbox (Testnet): Order status is ${status.statusLabel}.`,
      requiresManualReconciliation: status.normalizedStatus === "MERCHANT_SETTLEMENT_FAILED",
    };
  }
}
