import crypto from "crypto";
import type {
  AuthorizationProof,
  NormalizedQuote,
  PaymentRecord,
  PaymentStatus,
} from "./providers/types";

/**
 * Payment Safety & Idempotency Store (Prototype In-Memory Implementation)
 *
 * ENFORCED TODAY (in-memory, single Node process):
 * 1. Duplicate payment prevention via deterministic idempotency keys
 * 2. Concurrent execution lock (`inFlightIdempotencyKeys`) preventing double-spend races
 * 3. Expired quote & expired authorization rejection
 * 4. Single-use authorization nonce replay protection
 * 5. Strict 2-stage settlement invariant (`ONCHAIN_CONFIRMED` != `MERCHANT_SETTLED`)
 *
 * NOT YET PERSISTENT (requires Postgres/Redis unique constraints before production):
 * - All state resets on server restart or across horizontally scaled instances.
 */

export function computeIdempotencyKey(params: {
  qrHash: string;
  fiatAmountThb: number;
  quoteId: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(`${params.qrHash}:${params.fiatAmountThb.toFixed(2)}:${params.quoteId}`)
    .digest("hex");
}

export function isQuoteExpired(quote: NormalizedQuote, nowMs = Date.now()): boolean {
  return nowMs > quote.expiresAt;
}

export function isMerchantPaid(status: PaymentStatus): boolean {
  return status === "MERCHANT_SETTLED";
}

/** Redacts sensitive fields before writing any diagnostic log. */
export function sanitizeForLog(input: Record<string, unknown>): Record<string, unknown> {
  const redactedKeys = new Set([
    "privateKey",
    "signature",
    "authorization",
    "qrCode",
    "rawQr",
    "raw",
    "PAYMENT-SIGNATURE",
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    out[k] = redactedKeys.has(k) ? "[REDACTED]" : v;
  }
  return out;
}

export class InMemoryPaymentLedger {
  private quotes = new Map<string, NormalizedQuote>();
  private paymentsById = new Map<string, PaymentRecord>();
  private paymentIdByIdempotency = new Map<string, string>();
  private inFlightKeys = new Set<string>();
  private usedNonces = new Set<string>();

  saveQuote(quote: NormalizedQuote): void {
    this.quotes.set(quote.quoteId, quote);
  }

  getQuote(quoteId: string): NormalizedQuote | undefined {
    return this.quotes.get(quoteId);
  }

  listPayments(): PaymentRecord[] {
    return Array.from(this.paymentsById.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  validateAndLockExecution(params: {
    quoteId: string;
    auth: AuthorizationProof;
    nowMs?: number;
  }):
    | { ok: true; quote: NormalizedQuote; idempotencyKey: string }
    | { ok: false; code: string; message: string; existingPayment?: PaymentRecord } {
    const nowMs = params.nowMs ?? Date.now();
    const quote = this.quotes.get(params.quoteId);
    if (!quote) {
      return {
        ok: false,
        code: "QUOTE_NOT_FOUND",
        message: "Quote not found (or in-memory store was reset by server restart).",
      };
    }

    const idempotencyKey = computeIdempotencyKey({
      qrHash: quote.qrHash,
      fiatAmountThb: quote.fiatAmount,
      quoteId: quote.quoteId,
    });

    const existingId = this.paymentIdByIdempotency.get(idempotencyKey);
    if (existingId) {
      return {
        ok: false,
        code: "DUPLICATE_PAYMENT",
        message: "Duplicate payment prevented by idempotency guard; returning existing payment record.",
        existingPayment: this.paymentsById.get(existingId),
      };
    }

    if (this.inFlightKeys.has(idempotencyKey)) {
      return {
        ok: false,
        code: "PAYMENT_IN_PROGRESS",
        message: "A concurrent payment attempt for this quote is already in progress.",
      };
    }

    if (this.usedNonces.has(params.auth.nonce.toLowerCase())) {
      return {
        ok: false,
        code: "REPLAY_DETECTED",
        message: "Authorization nonce has already been used. Replay blocked.",
      };
    }

    if (isQuoteExpired(quote, nowMs)) {
      return {
        ok: false,
        code: "QUOTE_EXPIRED",
        message: "Quote has expired. Request a fresh THB/USDC quote before authorizing.",
      };
    }

    const validBeforeSec = Number.parseInt(params.auth.validBefore, 10);
    if (!Number.isFinite(validBeforeSec) || validBeforeSec * 1000 <= nowMs) {
      return {
        ok: false,
        code: "AUTH_EXPIRED",
        message: "Wallet authorization window (validBefore) has already expired.",
      };
    }

    if (
      params.auth.value !== quote.cryptoAmountAtomic ||
      params.auth.to.toLowerCase() !== quote.payToAddress.toLowerCase()
    ) {
      return {
        ok: false,
        code: "AUTH_MISMATCH",
        message: "Signed authorization amount or recipient does not match the quoted terms.",
      };
    }

    // Acquire atomic in-process lock before returning
    this.inFlightKeys.add(idempotencyKey);
    return { ok: true, quote, idempotencyKey };
  }

  releaseExecutionLock(idempotencyKey: string): void {
    this.inFlightKeys.delete(idempotencyKey);
  }

  recordPayment(record: PaymentRecord): void {
    this.paymentsById.set(record.paymentId, record);
    this.paymentIdByIdempotency.set(record.idempotencyKey, record.paymentId);
    this.usedNonces.add(record.authorizationNonce.toLowerCase());
    this.inFlightKeys.delete(record.idempotencyKey);
  }
}

const globalForLedger = globalThis as unknown as { __promptPayLedger?: InMemoryPaymentLedger };
export const paymentLedger =
  globalForLedger.__promptPayLedger ?? (globalForLedger.__promptPayLedger = new InMemoryPaymentLedger());
