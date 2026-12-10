/**
 * AEON x402 V2 Adapter (Unsigned Probe + EIP-3009 Typed-Data Builder)
 *
 * SAFETY GUARDRAIL:
 * Real-money signed payment submission is HARD-DISABLED in this prototype.
 * Only unsigned GET requests (no PAYMENT-SIGNATURE header) are permitted
 * to inspect live x402 V2 payment requirements and corridor errors.
 */

export const AEON_SANDBOX_URL = "https://ai-api-sbx.aeonpay.ai/open/ai/402/payment";
export const AEON_PROD_UNSIGNED_URL = "https://ai-api.aeonpay.ai/open/ai/402/payment";
export const AEON_PUBLIC_TEST_APP_ID = "TEST000001";

export interface AeonProbeRequest {
  qrCode: string;
  amount?: string;
  email: string;
  network?: "BASE" | "BSC" | "X";
  token?: "USDC" | "USDT" | "USDG";
  environment?: "sandbox" | "prod_unsigned";
  appId?: string;
}

export interface AeonProbeResult {
  environment: "sandbox" | "prod_unsigned";
  endpointUrl: string;
  httpStatus: number | null;
  okForX402Quote: boolean;
  x402Version: number | null;
  orderNo: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  accepts: Array<{
    network: string;
    asset: string;
    amount: string;
    payTo: string;
    maxTimeoutSeconds?: number;
    extra?: Record<string, unknown>;
  }>;
  rawBody: unknown;
  probedAt: string;
}

export async function probeAeonX402Unsigned(
  req: AeonProbeRequest
): Promise<AeonProbeResult> {
  const environment = req.environment ?? "prod_unsigned";
  const baseUrl =
    environment === "sandbox" ? AEON_SANDBOX_URL : AEON_PROD_UNSIGNED_URL;

  const url = new URL(baseUrl);
  url.searchParams.set("appId", req.appId || AEON_PUBLIC_TEST_APP_ID);
  url.searchParams.set("qrCode", req.qrCode.trim());
  url.searchParams.set("email", req.email || "probe@example.com");
  url.searchParams.set("network", req.network || "BASE");
  url.searchParams.set("token", req.token || "USDC");
  if (req.amount) {
    url.searchParams.set("amount", req.amount);
  }

  try {
    // STRICTLY UNSIGNED: never attach PAYMENT-SIGNATURE header.
    const response = await fetch(url.toString(), {
      method: "GET",
      cache: "no-store",
    });

    const text = await response.text();
    let parsed: Record<string, unknown> | string;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = text.slice(0, 400);
    }

    const obj = typeof parsed === "object" && parsed !== null ? parsed : null;
    const accepts =
      obj && Array.isArray(obj.accepts)
        ? (obj.accepts as AeonProbeResult["accepts"])
        : [];
    const okForX402Quote =
      response.status === 402 && obj !== null && obj.x402Version === 2 && accepts.length > 0;

    return {
      environment,
      endpointUrl: baseUrl,
      httpStatus: response.status,
      okForX402Quote,
      x402Version: obj && typeof obj.x402Version === "number" ? obj.x402Version : null,
      orderNo: obj && typeof obj.orderNo === "string" ? obj.orderNo : null,
      errorCode: obj && typeof obj.code === "string" ? obj.code : null,
      errorMessage:
        obj && typeof obj.msg === "string"
          ? obj.msg
          : response.status === 405
            ? "HTTP 405 (IP not allowlisted / WAF blocked)"
            : null,
      accepts,
      rawBody: parsed,
      probedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      environment,
      endpointUrl: baseUrl,
      httpStatus: null,
      okForX402Quote: false,
      x402Version: null,
      orderNo: null,
      errorCode: "NETWORK_ERROR",
      errorMessage: err instanceof Error ? err.message : String(err),
      accepts: [],
      rawBody: null,
      probedAt: new Date().toISOString(),
    };
  }
}

/**
 * Builds standard EIP-3009 TransferWithAuthorization typed data for Base USDC
 * matching AEON's x402 V2 specification (usable with browser wallets via eth_signTypedData_v4).
 */
export function buildEip3009TypedData(params: {
  domain: { name: string; version: string; chainId: number; verifyingContract: string };
  from: string;
  to: string;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: string;
}) {
  return {
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization" as const,
    domain: params.domain,
    message: {
      from: params.from,
      to: params.to,
      value: params.value,
      validAfter: params.validAfter,
      validBefore: params.validBefore,
      nonce: params.nonce,
    },
  };
}
