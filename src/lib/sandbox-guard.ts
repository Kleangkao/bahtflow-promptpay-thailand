import crypto from "crypto";

/**
 * Sandbox API guard (server-side only).
 *
 * Protects the testnet-only provider routes against abuse and cross-session access:
 *  - Signed, httpOnly session cookie (stateless; works across serverless instances)
 *  - HMAC ownership tokens binding quotes/orders to the session that created them
 *  - Optional shared access code (SANDBOX_ACCESS_CODE) as a second gate behind
 *    Vercel Deployment Protection
 *  - Same-origin check, body-size limit, strict input validation
 *  - Best-effort per-instance rate limiting (in-memory; replace with Redis/KV before scale)
 *  - Hard production kill-switch: real-money settlement can never be enabled from here
 */

export const SESSION_COOKIE = "bf_sbx";
const MAX_BODY_BYTES = 8 * 1024;

function sessionSecret(): string {
  const explicit = process.env.SESSION_SECRET || process.env.SANDBOX_SESSION_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  const base = process.env.GAIAN_PROD_API_SECRET || process.env.GAIAN_API_SECRET;
  if (!base) throw new Error("Session signing secret unavailable.");
  // Derived key: never equals the Gaian secret itself and never leaves the server.
  return crypto.createHmac("sha256", base).update("bahtflow-sandbox-session-v1").digest("hex");
}

function hmac(value: string): string {
  return crypto.createHmac("sha256", sessionSecret()).update(value).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** Production settlement is hard-disabled in this build. */
export function assertProductionDisabled(): void {
  if (process.env.BAHTFLOW_ENABLE_PRODUCTION_PAYMENTS === "true") {
    throw new Error(
      "Production payments are disabled in this build. Remove BAHTFLOW_ENABLE_PRODUCTION_PAYMENTS."
    );
  }
}

export function readSession(request: Request): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (!match) return null;
  const [sid, sig] = decodeURIComponent(match[1]).split(".");
  if (!sid || !sig || !/^[A-Za-z0-9_-]{16,64}$/.test(sid)) return null;
  return safeEqual(sig, hmac(`sid:${sid}`)) ? sid : null;
}

export function newSession(): { sid: string; cookie: string } {
  const sid = crypto.randomBytes(18).toString("base64url");
  const value = `${sid}.${hmac(`sid:${sid}`)}`;
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  // 30-day persistent HttpOnly cookie; SameSite=Lax preserves session across Gaian KYC redirects
  // while state-changing POST routes remain protected by checkSameOrigin().
  return {
    sid,
    cookie: `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`,
  };
}

export function quoteToken(sid: string, quoteId: string): string {
  return hmac(`quote:${sid}:${quoteId}`);
}

export function orderToken(sid: string, orderId: string): string {
  return hmac(`order:${sid}:${orderId}`);
}

export function verifyToken(expected: string, provided: unknown): boolean {
  return typeof provided === "string" && provided.length > 0 && safeEqual(expected, provided);
}

export function checkAccessCode(request: Request): boolean {
  const code = process.env.SANDBOX_ACCESS_CODE;
  if (!code) return true; // Not configured: rely on Vercel Deployment Protection / local only
  const provided = request.headers.get("x-sandbox-access") ?? "";
  return safeEqual(hmac(`code:${provided}`), hmac(`code:${code}`));
}

export function accessCodeRequired(): boolean {
  return Boolean(process.env.SANDBOX_ACCESS_CODE);
}

/** Rejects cross-site browser requests (CSRF / hotlinking of the sandbox API). */
export function checkSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Same-origin fetches from some browsers / server tools omit Origin
  try {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function readJsonBody<T>(request: Request): Promise<T> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new GuardError(413, "Request body too large.");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new GuardError(400, "Invalid JSON body.");
  }
}

export class GuardError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ---------- Rate limiting (best effort, per serverless instance) ----------
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    }
    return true;
  }
  if (b.count >= limit) return false;
  b.count += 1;
  return true;
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local"
  );
}

// ---------- Input validation ----------
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export const isSolanaAddress = (v: unknown): v is string =>
  typeof v === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);

export const isEvmAddress = (v: unknown): v is string =>
  typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v);

export const isSolanaSignature = (v: unknown): v is string =>
  typeof v === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v);

export const isEvmTxHash = (v: unknown): v is string =>
  typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);

export const isQrPayload = (v: unknown): v is string =>
  typeof v === "string" && v.length >= 20 && v.length <= 512 && /^[\x20-\x7E]+$/.test(v);
