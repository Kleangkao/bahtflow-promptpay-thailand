import { describe, expect, it } from "vitest";
import { getThaiQrFixtures, parseThaiPromptPayQr } from "@/lib/promptpay";
import {
  SIMULATED_DEMO_CHAIN_ID,
  SIMULATED_NON_TRANSFERABLE_CONTRACT,
  SimulatedPromptPayProvider,
} from "@/lib/providers/simulated";
import { InMemoryPaymentLedger, isMerchantPaid, sanitizeForLog } from "@/lib/safety";
import type { AuthorizationProof } from "@/lib/providers/types";

describe("Thai PromptPay EMVCo Parser & Separated Classification", () => {
  const fixtures = getThaiQrFixtures();

  it("parses Tag 30 Dynamic QR and keeps merchant identity unverified from raw QR alone", () => {
    const fx = fixtures.find((f) => f.id === "th-tag30-dynamic")!;
    expect(fx.isSyntheticFixture).toBe(true);
    const parsed = parseThaiPromptPayQr(fx.qr);

    expect(parsed.validCrc).toBe(true);
    expect(parsed.isThailandThb).toBe(true);
    expect(parsed.paymentMechanism).toBe("TAG_30_BILL_PAYMENT");
    expect(parsed.merchantIdentityStatus).toBe("UNVERIFIED_FROM_QR");
    expect(parsed.providerEligibility).toBe("REQUIRES_PROVIDER_CHECK_TAG30");
    expect(parsed.initiationMode).toBe("DYNAMIC");
    expect(parsed.amountThb).toBe(245.5);
    expect(parsed.billerId).toBe("010553609264101");
    expect(parsed.ref1).toBe("INV20260088");
    expect(parsed.ref2).toBe("POS02");
  });

  it("parses Tag 29 Tax ID (juristic person or national ID) without assuming personal-only", () => {
    const fx = fixtures.find((f) => f.id === "th-tag29-taxid-static")!;
    const parsed = parseThaiPromptPayQr(fx.qr);

    expect(parsed.validCrc).toBe(true);
    expect(parsed.paymentMechanism).toBe("TAG_29_CREDIT_TRANSFER");
    expect(parsed.merchantIdentityStatus).toBe("UNVERIFIED_FROM_QR");
    expect(parsed.providerEligibility).toBe("REQUIRES_PROVIDER_CHECK_TAG29");
    expect(parsed.proxyType).toBe("NATIONAL_OR_TAX_ID");
    expect(parsed.proxyValue).toBe("0105561012345");
    expect(parsed.amountThb).toBeNull();
  });

  it("rejects corrupted CRC checksum", () => {
    const fx = fixtures.find((f) => f.id === "th-tag30-dynamic")!;
    const tampered = fx.qr.slice(0, -4) + "DEAD";
    const parsed = parseThaiPromptPayQr(tampered);

    expect(parsed.validCrc).toBe(false);
    expect(parsed.providerEligibility).toBe("UNSUPPORTED");
    expect(parsed.errors.some((e) => e.includes("CRC16"))).toBe(true);
  });

  it("rejects non-Thailand (Vietnam VietQR) QR codes", () => {
    const vietQr =
      "00020101021138560010A0000007270126000697041501121170028740400208QRIBFTTA53037045802VN63048A1C";
    const parsed = parseThaiPromptPayQr(vietQr);

    expect(parsed.validCrc).toBe(true);
    expect(parsed.isThailandThb).toBe(false);
    expect(parsed.paymentMechanism).toBe("NON_THAI_EMV");
    expect(parsed.providerEligibility).toBe("UNSUPPORTED");
  });
});

describe("Payment Safety: Non-Transferable Simulation, Expiry, Concurrency, Replay & 2-Stage Settlement", () => {
  const provider = new SimulatedPromptPayProvider();
  const tag30Dynamic = getThaiQrFixtures().find((f) => f.id === "th-tag30-dynamic")!;

  function makeAuth(
    quote: Awaited<ReturnType<typeof provider.createQuote>>,
    nonce: string
  ): AuthorizationProof {
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      from: "0x1111111111111111111111111111111111111111",
      to: quote.payToAddress,
      value: quote.cryptoAmountAtomic,
      validAfter: String(nowSec - 30),
      validBefore: String(nowSec + 300),
      nonce,
      signature: "0x" + "ab".repeat(65),
      signedBy: "SIMULATED_SIGNER",
    };
  }

  it("NEVER targets real mainnet chainIds or real token contracts in simulated quotes", async () => {
    const parsed = parseThaiPromptPayQr(tag30Dynamic.qr);
    const quote = await provider.createQuote({ parsedQr: parsed, amountThb: 245.5 });

    const forbiddenChainIds = [1, 56, 137, 8453, 42161, 10];
    expect(forbiddenChainIds).not.toContain(quote.chainId);
    expect(forbiddenChainIds).not.toContain(quote.eip712Domain.chainId);
    expect(quote.chainId).toBe(SIMULATED_DEMO_CHAIN_ID);
    expect(quote.tokenAddress).toBe(SIMULATED_NON_TRANSFERABLE_CONTRACT);
    expect(quote.eip712Domain.verifyingContract).toBe(SIMULATED_NON_TRANSFERABLE_CONTRACT);
  });

  it("blocks concurrent in-flight execution attempts for the same quote", async () => {
    const ledger = new InMemoryPaymentLedger();
    const parsed = parseThaiPromptPayQr(tag30Dynamic.qr);
    const quote = await provider.createQuote({ parsedQr: parsed, amountThb: 245.5 });
    ledger.saveQuote(quote);

    const auth1 = makeAuth(quote, "0x" + "11".repeat(32));
    const auth2 = makeAuth(quote, "0x" + "22".repeat(32));

    const first = ledger.validateAndLockExecution({ quoteId: quote.quoteId, auth: auth1 });
    expect(first.ok).toBe(true);

    const concurrent = ledger.validateAndLockExecution({ quoteId: quote.quoteId, auth: auth2 });
    expect(concurrent.ok).toBe(false);
    if (!concurrent.ok) expect(concurrent.code).toBe("PAYMENT_IN_PROGRESS");

    if (first.ok) ledger.releaseExecutionLock(first.idempotencyKey);
  });

  it("blocks expired quotes, duplicate payments, and nonce replay", async () => {
    const ledger = new InMemoryPaymentLedger();
    const parsed = parseThaiPromptPayQr(tag30Dynamic.qr);
    const quote1 = await provider.createQuote({ parsedQr: parsed, amountThb: 245.5 });
    const quote2 = await provider.createQuote({ parsedQr: parsed, amountThb: 245.5 });
    ledger.saveQuote(quote1);
    ledger.saveQuote(quote2);

    const expiredCheck = ledger.validateAndLockExecution({
      quoteId: quote1.quoteId,
      auth: makeAuth(quote1, "0x" + "aa".repeat(32)),
      nowMs: quote1.expiresAt + 1000,
    });
    expect(expiredCheck.ok).toBe(false);
    if (!expiredCheck.ok) expect(expiredCheck.code).toBe("QUOTE_EXPIRED");

    const sharedNonce = "0x" + "02".repeat(32);
    const auth1 = makeAuth(quote1, sharedNonce);
    const first = ledger.validateAndLockExecution({ quoteId: quote1.quoteId, auth: auth1 });
    expect(first.ok).toBe(true);
    if (first.ok) {
      ledger.recordPayment({
        paymentId: "pay_1",
        idempotencyKey: first.idempotencyKey,
        quoteId: quote1.quoteId,
        providerId: quote1.providerId,
        isSimulated: true,
        status: "MERCHANT_SETTLED",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        fiatAmountThb: quote1.fiatAmount,
        cryptoAmountFormatted: quote1.cryptoAmountFormatted,
        tokenSymbol: quote1.tokenSymbol,
        network: quote1.network,
        merchantLabel: "SILOM NOODLE HOUSE",
        paymentMechanism: parsed.paymentMechanism,
        authorizationNonce: sharedNonce,
        onChainTxHash: "0xsim_1",
        onChainConfirmedAt: Date.now(),
        merchantSettlementRef: "SIM-NITMX-1",
        merchantSettledAt: Date.now(),
        statusMessage: "ok",
        requiresManualReconciliation: false,
      });
    }

    const dup = ledger.validateAndLockExecution({ quoteId: quote1.quoteId, auth: auth1 });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe("DUPLICATE_PAYMENT");

    const replay = ledger.validateAndLockExecution({
      quoteId: quote2.quoteId,
      auth: makeAuth(quote2, sharedNonce),
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.code).toBe("REPLAY_DETECTED");
  });

  it("never reports ambiguous or failed-after-onchain settlement as merchant-paid and redacts logs", async () => {
    const parsed = parseThaiPromptPayQr(tag30Dynamic.qr);
    const quote = await provider.createQuote({ parsedQr: parsed, amountThb: 245.5 });
    const auth = makeAuth(quote, "0x" + "03".repeat(32));

    const ambiguous = await provider.executeSettlement(quote, auth, {
      simulateOutcome: "AMBIGUOUS",
    });
    expect(ambiguous.status).toBe("SETTLEMENT_AMBIGUOUS");
    expect(isMerchantPaid(ambiguous.status)).toBe(false);

    const failed = await provider.executeSettlement(quote, auth, {
      simulateOutcome: "FAILED_AFTER_ONCHAIN",
    });
    expect(failed.status).toBe("MERCHANT_SETTLEMENT_FAILED");
    expect(isMerchantPaid(failed.status)).toBe(false);
    expect(isMerchantPaid("ONCHAIN_CONFIRMED")).toBe(false);

    const safe = sanitizeForLog({
      quoteId: quote.quoteId,
      privateKey: "0xsecret",
      signature: "0xsig",
      qrCode: tag30Dynamic.qr,
    });
    expect(safe.privateKey).toBe("[REDACTED]");
    expect(safe.signature).toBe("[REDACTED]");
    expect(safe.qrCode).toBe("[REDACTED]");
    expect(safe.quoteId).toBe(quote.quoteId);
  });
});
