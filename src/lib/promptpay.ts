import { parse as promptparseDecode, validate } from "promptparse";

/**
 * Payment mechanism encoded in the EMVCo QR payload per Bank of Thailand
 * Thai QR Payment Standard.
 *
 * IMPORTANT:
 * - TAG_29_CREDIT_TRANSFER supports BOTH individuals (mobile/national ID) AND
 *   juristic persons (13-digit corporate tax ID / e-wallet). Never assume Tag 29
 *   is strictly "personal".
 * - TAG_30_BILL_PAYMENT uses a registered 15-digit Biller ID / Merchant ID
 *   with Ref 1 / Ref 2.
 * - A raw QR payload alone NEVER proves verified merchant identity or
 *   provider eligibility; those must be confirmed by the settlement rail.
 */
export type PaymentMechanism =
  | "TAG_30_BILL_PAYMENT"
  | "TAG_29_CREDIT_TRANSFER"
  | "NON_THAI_EMV"
  | "INVALID";

export type MerchantIdentityStatus = "UNVERIFIED_FROM_QR" | "NOT_APPLICABLE";

export type ProviderEligibilityStatus =
  | "REQUIRES_PROVIDER_CHECK_TAG30"
  | "REQUIRES_PROVIDER_CHECK_TAG29"
  | "UNSUPPORTED";

export type QrInitiationMode = "STATIC" | "DYNAMIC" | "UNKNOWN";

export interface ParsedPromptPayQr {
  raw: string;
  validCrc: boolean;
  isThailandThb: boolean;
  paymentMechanism: PaymentMechanism;
  merchantIdentityStatus: MerchantIdentityStatus;
  providerEligibility: ProviderEligibilityStatus;
  initiationMode: QrInitiationMode;
  currencyCode: string | null;
  countryCode: string | null;
  amountThb: number | null;
  merchantName: string | null;
  merchantCity: string | null;
  // Tag 30 (Bill Payment / Registered Biller or Merchant ID)
  billerId: string | null;
  ref1: string | null;
  ref2: string | null;
  aid: string | null;
  // Tag 29 (PromptPay Credit Transfer — individual or juristic person)
  proxyType: "MOBILE" | "NATIONAL_OR_TAX_ID" | "EWALLET" | "OTA" | "UNKNOWN" | null;
  proxyValue: string | null;
  errors: string[];
  warnings: string[];
}

export function computeCrc16Ccitt(payloadWithoutChecksum: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutChecksum.length; i++) {
    crc ^= payloadWithoutChecksum.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function verifyEmvCrc(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 12) return false;
  const crcTagIdx = trimmed.lastIndexOf("6304");
  if (crcTagIdx === -1 || crcTagIdx + 8 !== trimmed.length) return false;
  const expected = trimmed.slice(crcTagIdx + 4).toUpperCase();
  const computed = computeCrc16Ccitt(trimmed.slice(0, crcTagIdx + 4));
  return expected === computed;
}

export function encodeTlv(tag: string, value: string): string {
  return `${tag}${String(value.length).padStart(2, "0")}${value}`;
}

export function buildEmvQr(fields: Array<[string, string]>): string {
  const body = fields.map(([t, v]) => encodeTlv(t, v)).join("") + "6304";
  return body + computeCrc16Ccitt(body);
}

function parseTlvMap(input: string): Map<string, string> {
  const map = new Map<string, string>();
  let i = 0;
  while (i + 4 <= input.length) {
    const tag = input.slice(i, i + 2);
    const len = Number.parseInt(input.slice(i + 2, i + 4), 10);
    if (!Number.isFinite(len) || len < 0 || i + 4 + len > input.length) {
      break;
    }
    const val = input.slice(i + 4, i + 4 + len);
    map.set(tag, val);
    i += 4 + len;
  }
  return map;
}

export function parseThaiPromptPayQr(rawInput: string): ParsedPromptPayQr {
  const raw = rawInput.trim();
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!raw || raw.length < 16) {
    return {
      raw,
      validCrc: false,
      isThailandThb: false,
      paymentMechanism: "INVALID",
      merchantIdentityStatus: "NOT_APPLICABLE",
      providerEligibility: "UNSUPPORTED",
      initiationMode: "UNKNOWN",
      currencyCode: null,
      countryCode: null,
      amountThb: null,
      merchantName: null,
      merchantCity: null,
      billerId: null,
      ref1: null,
      ref2: null,
      aid: null,
      proxyType: null,
      proxyValue: null,
      errors: ["QR payload is empty or too short to be a valid EMVCo QR code."],
      warnings,
    };
  }

  const validCrc = verifyEmvCrc(raw);
  if (!validCrc) {
    errors.push("Invalid EMVCo CRC16 checksum (Tag 63). Do not pay tampered or corrupted QRs.");
  }

  const pp = promptparseDecode(raw, false);
  const top = parseTlvMap(raw);

  const initiationRaw = pp?.getTagValue("01") ?? top.get("01") ?? null;
  const initiationMode: QrInitiationMode =
    initiationRaw === "11" ? "STATIC" : initiationRaw === "12" ? "DYNAMIC" : "UNKNOWN";

  const currencyCode = pp?.getTagValue("53") ?? top.get("53") ?? null;
  const countryCode = (pp?.getTagValue("58") ?? top.get("58") ?? null)?.toUpperCase() ?? null;
  const amountStr = pp?.getTagValue("54") ?? top.get("54") ?? null;
  const parsedAmount = amountStr !== null ? Number.parseFloat(amountStr) : null;
  const amountThb =
    parsedAmount !== null && Number.isFinite(parsedAmount) && parsedAmount > 0
      ? parsedAmount
      : null;

  const merchantName = pp?.getTagValue("59") ?? top.get("59") ?? null;
  const merchantCity = pp?.getTagValue("60") ?? top.get("60") ?? null;

  const isThailandThb = countryCode === "TH" && currencyCode === "764";
  if (!isThailandThb) {
    errors.push(
      `Unsupported corridor/currency (country=${countryCode ?? "unknown"}, currency=${currencyCode ?? "unknown"}). Scope is Thailand (TH) / THB (764) only.`
    );
  }

  let paymentMechanism: PaymentMechanism = isThailandThb ? "INVALID" : "NON_THAI_EMV";
  let aid: string | null = null;
  let billerId: string | null = null;
  let ref1: string | null = null;
  let ref2: string | null = null;
  let proxyType: ParsedPromptPayQr["proxyType"] = null;
  let proxyValue: string | null = null;

  const tag30Raw = top.get("30");
  const tag29Raw = top.get("29");
  const ppBillPay = validate.billPayment(raw);

  if (tag30Raw) {
    const sub = parseTlvMap(tag30Raw);
    aid = sub.get("00") ?? null;
    if (aid === "A000000677010112" || aid === "A000000677012006" || ppBillPay) {
      paymentMechanism = "TAG_30_BILL_PAYMENT";
      billerId = sub.get("01") ?? ppBillPay?.billerId ?? null;
      ref1 = sub.get("02") ?? ppBillPay?.ref1 ?? null;
      ref2 = sub.get("03") ?? ppBillPay?.ref2 ?? null;
    } else {
      errors.push(`Unrecognized Tag 30 AID (${aid ?? "missing"}).`);
    }
  } else if (tag29Raw) {
    const sub = parseTlvMap(tag29Raw);
    aid = sub.get("00") ?? null;
    if (aid === "A000000677010111" || aid === "A000000677010114") {
      paymentMechanism = "TAG_29_CREDIT_TRANSFER";
      if (sub.has("01")) {
        proxyType = "MOBILE";
        proxyValue = sub.get("01") ?? null;
      } else if (sub.has("02")) {
        proxyType = "NATIONAL_OR_TAX_ID";
        proxyValue = sub.get("02") ?? null;
      } else if (sub.has("03")) {
        proxyType = "EWALLET";
        proxyValue = sub.get("03") ?? null;
      } else if (sub.has("04")) {
        proxyType = "OTA";
        proxyValue = sub.get("04") ?? null;
      } else {
        proxyType = "UNKNOWN";
      }
      warnings.push(
        "Tag 29 (PromptPay Credit Transfer) can belong to an individual or a juristic person (corporate Tax ID). Merchant identity and eligibility must be confirmed by the settlement provider."
      );
    } else {
      errors.push(`Unrecognized Tag 29 AID (${aid ?? "missing"}).`);
    }
  } else if (isThailandThb) {
    errors.push("Neither Tag 29 (PromptPay Credit Transfer) nor Tag 30 (Thai QR Bill Payment) was found.");
  }

  if (initiationMode === "STATIC" && amountThb === null) {
    warnings.push("Static QR without embedded amount — user must enter the THB amount before quoting.");
  }

  const merchantIdentityStatus: MerchantIdentityStatus =
    validCrc &&
    isThailandThb &&
    (paymentMechanism === "TAG_30_BILL_PAYMENT" || paymentMechanism === "TAG_29_CREDIT_TRANSFER")
      ? "UNVERIFIED_FROM_QR"
      : "NOT_APPLICABLE";

  const providerEligibility: ProviderEligibilityStatus =
    !validCrc || !isThailandThb
      ? "UNSUPPORTED"
      : paymentMechanism === "TAG_30_BILL_PAYMENT"
        ? "REQUIRES_PROVIDER_CHECK_TAG30"
        : paymentMechanism === "TAG_29_CREDIT_TRANSFER"
          ? "REQUIRES_PROVIDER_CHECK_TAG29"
          : "UNSUPPORTED";

  return {
    raw,
    validCrc,
    isThailandThb,
    paymentMechanism,
    merchantIdentityStatus,
    providerEligibility,
    initiationMode,
    currencyCode,
    countryCode,
    amountThb,
    merchantName,
    merchantCity,
    billerId,
    ref1,
    ref2,
    aid,
    proxyType,
    proxyValue,
    errors,
    warnings,
  };
}

export interface QrFixture {
  id: string;
  label: string;
  description: string;
  isSyntheticFixture: true;
  qr: string;
  suggestedAmountThb?: number;
}

export function getThaiQrFixtures(): QrFixture[] {
  const tag30Static = buildEmvQr([
    ["00", "01"],
    ["01", "11"],
    [
      "30",
      encodeTlv("00", "A000000677010112") +
        encodeTlv("01", "010553609264101") +
        encodeTlv("02", "CAFE2026001"),
    ],
    ["52", "5812"],
    ["53", "764"],
    ["58", "TH"],
    ["59", "SUKHUMVIT ROASTERS"],
    ["60", "BANGKOK"],
  ]);

  const tag30Dynamic = buildEmvQr([
    ["00", "01"],
    ["01", "12"],
    [
      "30",
      encodeTlv("00", "A000000677010112") +
        encodeTlv("01", "010553609264101") +
        encodeTlv("02", "INV20260088") +
        encodeTlv("03", "POS02"),
    ],
    ["52", "5812"],
    ["53", "764"],
    ["54", "245.50"],
    ["58", "TH"],
    ["59", "SILOM NOODLE HOUSE"],
    ["60", "BANGKOK"],
  ]);

  const tag29TaxIdStatic = buildEmvQr([
    ["00", "01"],
    ["01", "11"],
    ["29", encodeTlv("00", "A000000677010111") + encodeTlv("02", "0105561012345")],
    ["53", "764"],
    ["58", "TH"],
  ]);

  const tag29MobileDynamic = buildEmvQr([
    ["00", "01"],
    ["01", "12"],
    ["29", encodeTlv("00", "A000000677010111") + encodeTlv("01", "0066812345678")],
    ["53", "764"],
    ["54", "120.00"],
    ["58", "TH"],
  ]);

  return [
    {
      id: "th-tag30-dynamic",
      label: "[Synthetic] Tag 30 Dynamic (245.50 THB)",
      description: "Structurally valid synthetic Bill Payment QR (unregistered test Biller ID).",
      isSyntheticFixture: true,
      qr: tag30Dynamic,
    },
    {
      id: "th-tag30-static",
      label: "[Synthetic] Tag 30 Static (Enter THB)",
      description: "Structurally valid synthetic static Bill Payment QR.",
      isSyntheticFixture: true,
      qr: tag30Static,
      suggestedAmountThb: 140,
    },
    {
      id: "th-tag29-taxid-static",
      label: "[Synthetic] Tag 29 Tax ID Static (Enter THB)",
      description: "Synthetic PromptPay Credit Transfer QR using a 13-digit Tax/National ID proxy.",
      isSyntheticFixture: true,
      qr: tag29TaxIdStatic,
      suggestedAmountThb: 180,
    },
    {
      id: "th-tag29-dynamic",
      label: "[Synthetic] Tag 29 Mobile Dynamic (120.00 THB)",
      description: "Synthetic PromptPay Credit Transfer QR with mobile proxy and embedded amount.",
      isSyntheticFixture: true,
      qr: tag29MobileDynamic,
    },
  ];
}
