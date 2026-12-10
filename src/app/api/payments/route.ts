import crypto from "crypto";
import { NextResponse } from "next/server";
import { SimulatedPromptPayProvider } from "@/lib/providers/simulated";
import type {
  AuthorizationProof,
  NormalizedQuote,
  PaymentRecord,
} from "@/lib/providers/types";
import type { PaymentMechanism } from "@/lib/promptpay";
import { paymentLedger } from "@/lib/safety";

const simulatedProvider = new SimulatedPromptPayProvider();

export async function GET() {
  return NextResponse.json({
    payments: paymentLedger.listPayments(),
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      quoteId?: string;
      quote?: NormalizedQuote;
      merchantLabel?: string;
      paymentMechanism?: PaymentMechanism;
      auth?: AuthorizationProof;
      simulateOutcome?: "SETTLED" | "AMBIGUOUS" | "FAILED_AFTER_ONCHAIN";
    };

    if (!body.quoteId || !body.auth) {
      return NextResponse.json(
        { error: "quoteId and auth payload are required." },
        { status: 400 }
      );
    }

    // Serverless-safe hydration for simulated quotes when /api/quotes and /api/payments
    // run on separate ephemeral instances (e.g. Vercel serverless functions).
    if (
      !paymentLedger.getQuote(body.quoteId) &&
      body.quote &&
      body.quote.isSimulated &&
      body.quote.quoteId === body.quoteId
    ) {
      paymentLedger.saveQuote(body.quote);
    }

    const check = paymentLedger.validateAndLockExecution({
      quoteId: body.quoteId,
      auth: body.auth,
    });

    if (!check.ok) {
      const status =
        check.code === "DUPLICATE_PAYMENT" || check.code === "PAYMENT_IN_PROGRESS"
          ? 409
          : check.code === "QUOTE_EXPIRED" || check.code === "AUTH_EXPIRED"
            ? 410
            : 400;
      return NextResponse.json(
        {
          error: check.message,
          code: check.code,
          existingPayment: check.existingPayment ?? null,
        },
        { status }
      );
    }

    try {
      const settlement = await simulatedProvider.executeSettlement(check.quote, body.auth, {
        simulateOutcome: body.simulateOutcome ?? "SETTLED",
      });

      const now = Date.now();
      const record: PaymentRecord = {
        paymentId: `pay_${crypto.randomBytes(6).toString("hex")}`,
        idempotencyKey: check.idempotencyKey,
        quoteId: check.quote.quoteId,
        providerId: check.quote.providerId,
        isSimulated: true,
        status: settlement.status,
        createdAt: now,
        updatedAt: now,
        fiatAmountThb: check.quote.fiatAmount,
        cryptoAmountFormatted: check.quote.cryptoAmountFormatted,
        tokenSymbol: check.quote.tokenSymbol,
        network: check.quote.network,
        merchantLabel: body.merchantLabel || "Thai PromptPay Recipient (Unverified)",
        paymentMechanism: body.paymentMechanism ?? "TAG_30_BILL_PAYMENT",
        authorizationNonce: body.auth.nonce,
        onChainTxHash: settlement.onChainTxHash,
        onChainConfirmedAt: settlement.onChainTxHash ? now : null,
        merchantSettlementRef: settlement.merchantSettlementRef,
        merchantSettledAt: settlement.status === "MERCHANT_SETTLED" ? now : null,
        statusMessage: settlement.statusMessage,
        requiresManualReconciliation: settlement.requiresManualReconciliation,
      };

      paymentLedger.recordPayment(record);
      return NextResponse.json({ payment: record });
    } finally {
      paymentLedger.releaseExecutionLock(check.idempotencyKey);
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Payment execution failed" },
      { status: 500 }
    );
  }
}
