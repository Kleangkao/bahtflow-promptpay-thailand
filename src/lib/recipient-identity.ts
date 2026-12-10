import crypto from "crypto";
import type { ParsedPromptPayQr } from "./promptpay";

export interface RecipientIdentity {
  /** Immutable provider/QR-reported recipient name (never overwritten by user nickname). */
  providerRecipientName: string;
  /** Masked identifier safe for UI, logs, and storage (never exposes raw phone/National ID). */
  identifierLabel: string;
  /**
   * Hashed deterministic key for "Remember this recipient" (never stores raw phone/ID),
   * or null when the QR does not carry a uniquely identifying key.
   */
  matchKey: string | null;
  rememberEligible: boolean;
  rememberIneligibleReason?: string;
}

export interface RememberedRecipientRule {
  nickname: string;
  expectedOfficialName: string;
  maskedIdentifier: string;
  updatedAt: number;
}

/** Masks sensitive PromptPay identifiers (mobile, National ID, biller ID) to last 4 chars. */
export function maskPromptPayIdentifier(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 4) return "••••";
  return `••••${clean.slice(-4)}`;
}

function getRecipientHmacSecret(): string {
  return (
    process.env.RECIPIENT_HASH_SECRET ||
    process.env.SANDBOX_SESSION_SECRET ||
    process.env.GAIAN_API_SECRET ||
    "bahtflow-local-dev-recipient-hmac-v1"
  );
}

export function hashMatchValue(value: string, secret = getRecipientHmacSecret()): string {
  return crypto
    .createHmac("sha256", secret)
    .update(value.trim())
    .digest("hex")
    .slice(0, 16);
}

/**
 * Derives a reliable, privacy-preserving recipient identity from a parsed Thai PromptPay QR.
 *
 * Rules:
 * - NEVER match by recipient name alone.
 * - NEVER store raw National IDs or mobile numbers in `matchKey` or `identifierLabel`.
 * - Tag 29 proxies (MOBILE, NATIONAL_OR_TAX_ID, EWALLET) uniquely identify a recipient
 *   (hashed into `matchKey`).
 * - Tag 30 Bill Payment (`billerId` + `ref1`): because EMVCo Tag 30 cannot establish from
 *   the QR alone whether a `billerId` + `ref1` belongs exclusively to one physical shop
 *   (e.g., shared aggregators/wallets or customer-account `ref1`), automatic matching is
 *   disabled (`rememberEligible: false`).
 */
export function resolveRecipientIdentity(params: {
  parsed: ParsedPromptPayQr;
  providerBeneficiaryName?: string | null;
}): RecipientIdentity {
  const { parsed, providerBeneficiaryName } = params;
  const officialName =
    providerBeneficiaryName?.trim() ||
    parsed.merchantName?.trim() ||
    (parsed.billerId ? `PromptPay Biller ${maskPromptPayIdentifier(parsed.billerId)}` : null) ||
    (parsed.proxyValue ? `PromptPay ${maskPromptPayIdentifier(parsed.proxyValue)}` : null) ||
    "PromptPay Recipient";

  if (
    parsed.paymentMechanism === "TAG_29_CREDIT_TRANSFER" &&
    parsed.proxyType &&
    parsed.proxyType !== "UNKNOWN" &&
    parsed.proxyValue
  ) {
    const masked = maskPromptPayIdentifier(parsed.proxyValue);
    return {
      providerRecipientName: officialName,
      identifierLabel: `PromptPay ${parsed.proxyType === "MOBILE" ? "Mobile" : "ID"} · ${masked}`,
      matchKey: `tag29:${parsed.proxyType}:${hashMatchValue(parsed.proxyValue)}`,
      rememberEligible: true,
    };
  }

  if (parsed.paymentMechanism === "TAG_30_BILL_PAYMENT" && parsed.billerId) {
    const masked = maskPromptPayIdentifier(parsed.billerId);
    return {
      providerRecipientName: officialName,
      identifierLabel: `Biller ID · ${masked}`,
      matchKey: null,
      rememberEligible: false,
      rememberIneligibleReason:
        "Tag 30 biller IDs and references can be shared across shops or accounts, so nicknames apply to this payment only.",
    };
  }

  return {
    providerRecipientName: officialName,
    identifierLabel: "PromptPay QR",
    matchKey: null,
    rememberEligible: false,
    rememberIneligibleReason: "No unique recipient identifier was provided for this QR.",
  };
}

/**
 * Checks whether a remembered rule can be safely applied to the current QR's recipient.
 * If the official registered name changed for the same PromptPay proxy (e.g. phone number
 * reassigned), refuses to silently apply the old nickname and surfaces `identityChanged`.
 */
export function matchRememberedNickname(params: {
  identity: RecipientIdentity;
  rules: Record<string, RememberedRecipientRule>;
}): {
  nickname: string | null;
  identityChanged: boolean;
  previousOfficialName?: string;
} {
  const { identity, rules } = params;
  if (!identity.matchKey) {
    return { nickname: null, identityChanged: false };
  }
  const rule = rules[identity.matchKey];
  if (!rule) {
    return { nickname: null, identityChanged: false };
  }

  const norm = (s: string) => s.trim().toLowerCase();
  if (
    rule.expectedOfficialName &&
    norm(rule.expectedOfficialName) !== norm(identity.providerRecipientName)
  ) {
    return {
      nickname: null,
      identityChanged: true,
      previousOfficialName: rule.expectedOfficialName,
    };
  }

  return { nickname: rule.nickname, identityChanged: false };
}
