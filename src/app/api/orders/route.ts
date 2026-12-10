import crypto from "crypto";
import { NextResponse } from "next/server";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58Decode } from "@/lib/solana-wire";
import type { AppEnvironment, OrderStatus, RefundStatus } from "@/lib/db/sqlite-store";
import { getBahtFlowStore } from "@/lib/db/store";
import { getProductionLimits } from "@/lib/providers/gaian-production";
import { reconcileProductionOrder } from "@/lib/reconciliation";
import {
  GuardError,
  checkSameOrigin,
  isSolanaAddress,
  newSession,
  quoteToken,
  readJsonBody,
  readSession,
  verifyToken,
} from "@/lib/sandbox-guard";
import { hashMatchValue } from "@/lib/recipient-identity";

export const runtime = "nodejs";

function attachCookie(res: NextResponse, cookie: string | null): NextResponse {
  if (cookie) res.headers.append("Set-Cookie", cookie);
  return res;
}

function parseEnv(raw: string | null | undefined): AppEnvironment {
  if (raw === "testnet" || raw === "production") return raw;
  return "demo";
}

export async function GET(request: Request) {
  let sid = readSession(request);
  let setCookie: string | null = null;
  if (!sid) {
    const created = newSession();
    sid = created.sid;
    setCookie = created.cookie;
  }

  const url = new URL(request.url);
  const env = parseEnv(url.searchParams.get("env"));
  const skipAutoReconcile = url.searchParams.get("reconcile") === "0";
  const store = getBahtFlowStore();
  const user = await store.resolveOrCreateUserForSession(sid);

  // Automatically reconcile in-flight production orders on load/refresh so users
  // never require developer intervention after submitting a transaction.
  if (env === "production" && !skipAutoReconcile) {
    const inFlight = await store.listPendingRecoveryOrders(user.id, "production");
    for (const ord of inFlight.slice(0, 3)) {
      if (ord.status === "SUBMITTING" || ord.status === "ONCHAIN_CONFIRMED" || ord.status === "SETTLING") {
        try {
          await reconcileProductionOrder({ store, user, order: ord, sessionId: sid });
        } catch {
          // Non-blocking: return current persisted state if Gaian/RPC is transiently unreachable
        }
      }
    }
  }

  const orders = await store.listOrders(user.id, env);
  const pendingRecovery = await store.listPendingRecoveryOrders(user.id, env);

  return attachCookie(
    NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        walletAddress: user.walletAddress,
        authProvider: user.authProvider,
        gaianProdUserId: user.gaianProdUserId,
      },
      storageBackend: store.backend,
      environment: env,
      orders,
      pendingRecovery,
    }),
    setCookie
  );
}

interface OrdersPostBody {
  action?: "challenge" | "linkAccount" | "create" | "transition";
  email?: string;
  walletAddress?: string;
  authProvider?: string;
  explicitSwitch?: boolean;
  cdpAccessToken?: string;
  externalSignature?: string;
  challengeMessage?: string;
  challengeToken?: string;
  challengeExpiresAt?: number;
  environment?: AppEnvironment;
  idempotencyKey?: string;
  provider?: string;
  providerOrderId?: string;
  recipientName?: string;
  maskedIdentifier?: string;
  rawQr?: string;
  amountThb?: number;
  settlementUsdc?: number;
  feeUsdc?: number;
  fxRate?: number;
  status?: OrderStatus;
  orderId?: string;
  toStatus?: OrderStatus;
  onChainTxSig?: string;
  refundStatus?: RefundStatus;
  refundTxSig?: string;
  errorMessage?: string;
  note?: string;
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
  }

  let body: OrdersPostBody;
  try {
    body = await readJsonBody<OrdersPostBody>(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  let sid = readSession(request);
  let setCookie: string | null = null;
  if (!sid) {
    const created = newSession();
    sid = created.sid;
    setCookie = created.cookie;
  }

  const store = getBahtFlowStore();
  const user = await store.resolveOrCreateUserForSession(sid);

  try {
    if (body.action === "challenge") {
      if (!isSolanaAddress(body.walletAddress)) {
        return attachCookie(
          NextResponse.json({ error: "Valid Solana walletAddress required." }, { status: 400 }),
          setCookie
        );
      }
      const nonce = crypto.randomBytes(16).toString("hex");
      const expiresAt = Date.now() + 5 * 60_000;
      const message = `BahtFlow Wallet Ownership Verification\nWallet: ${body.walletAddress}\nNonce: ${nonce}\nExpires: ${new Date(expiresAt).toISOString()}`;
      const challengeToken = quoteToken(
        sid,
        `ownership:${body.walletAddress}:${nonce}:${expiresAt}:${crypto.createHash("sha256").update(message).digest("hex").slice(0, 16)}`
      );
      return attachCookie(
        NextResponse.json({
          challenge: {
            walletAddress: body.walletAddress,
            message,
            challengeToken,
            expiresAt,
          },
        }),
        setCookie
      );
    }

    if (body.action === "linkAccount") {
      let verifiedEndUserId: string | null = null;
      let verifiedCdpEmail: string | null = null;
      let verifiedExternalOwnership = false;

      if (
        body.authProvider &&
        body.authProvider !== "coinbase-cdp" &&
        body.authProvider !== "devnet-local" &&
        body.walletAddress &&
        body.externalSignature
      ) {
        if (!isSolanaAddress(body.walletAddress) || !body.challengeMessage || !body.challengeToken) {
          return attachCookie(
            NextResponse.json({ error: "Missing wallet ownership challenge parameters." }, { status: 400 }),
            setCookie
          );
        }
        const nonceMatch = body.challengeMessage.match(/Nonce:\s*([a-f0-9]{32})/i);
        const nonce = nonceMatch?.[1];
        const expiresAt = Number(body.challengeExpiresAt ?? 0);
        if (!nonce || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
          return attachCookie(
            NextResponse.json({ error: "Wallet ownership challenge expired." }, { status: 401 }),
            setCookie
          );
        }
        const expectedChallengeToken = quoteToken(
          sid,
          `ownership:${body.walletAddress}:${nonce}:${expiresAt}:${crypto.createHash("sha256").update(body.challengeMessage).digest("hex").slice(0, 16)}`
        );
        if (!verifyToken(expectedChallengeToken, body.challengeToken)) {
          return attachCookie(
            NextResponse.json({ error: "Invalid wallet ownership challenge token." }, { status: 401 }),
            setCookie
          );
        }
        try {
          const sigBytes = Buffer.from(body.externalSignature, "base64");
          const msgBytes = new TextEncoder().encode(body.challengeMessage);
          const pubBytes = base58Decode(body.walletAddress);
          const ok = ed25519.verify(sigBytes, msgBytes, pubBytes);
          if (!ok) {
            return attachCookie(
              NextResponse.json({ error: "Invalid Ed25519 wallet ownership signature." }, { status: 401 }),
              setCookie
            );
          }
          const consumed = await store.consumeNonce(`ed25519:${nonce}`, expiresAt);
          if (!consumed) {
            return attachCookie(
              NextResponse.json({ error: "Wallet ownership challenge already used." }, { status: 401 }),
              setCookie
            );
          }
          verifiedExternalOwnership = true;
        } catch {
          return attachCookie(
            NextResponse.json({ error: "Malformed Ed25519 wallet signature." }, { status: 401 }),
            setCookie
          );
        }
      }

      if (
        body.authProvider === "coinbase-cdp" &&
        body.walletAddress &&
        process.env.CDP_API_KEY_ID?.trim() &&
        process.env.CDP_API_KEY_SECRET?.trim()
      ) {
        if (!body.cdpAccessToken) {
          return attachCookie(
            NextResponse.json(
              { error: "Missing Coinbase access token for wallet ownership verification." },
              { status: 401 }
            ),
            setCookie
          );
        }
        try {
          const { CdpClient } = await import("@coinbase/cdp-sdk");
          const cdp = new CdpClient();
          const endUser = await cdp.endUser.validateAccessToken({
            accessToken: body.cdpAccessToken,
          });
          const ownedSolana = new Set<string>([
            ...(endUser.solanaAccounts ?? []),
            ...(endUser.solanaAccountObjects ?? []).map((a) => a.address),
          ]);
          if (!ownedSolana.has(body.walletAddress)) {
            return attachCookie(
              NextResponse.json(
                { error: "Wallet address does not belong to authenticated Coinbase user." },
                { status: 403 }
              ),
              setCookie
            );
          }
          verifiedEndUserId = endUser.userId ?? null;
          const authMethods = (endUser as { authenticationMethods?: Array<{ type?: string; email?: string }> }).authenticationMethods;
          const emailMethod = Array.isArray(authMethods)
            ? authMethods.find((m) => m?.type === "email" && typeof m?.email === "string")
            : undefined;
          verifiedCdpEmail = emailMethod?.email?.trim().toLowerCase() ?? null;
        } catch {
          return attachCookie(
            NextResponse.json(
              { error: "Coinbase access token verification failed." },
              { status: 401 }
            ),
            setCookie
          );
        }
      }

      // Never let a background Coinbase CDP auto-link overwrite an already-verified external wallet
      if (
        body.authProvider === "coinbase-cdp" &&
        !body.explicitSwitch &&
        user.authProvider === "external-ed25519-verified" &&
        user.walletAddress &&
        body.walletAddress &&
        user.walletAddress !== body.walletAddress
      ) {
        return attachCookie(
          NextResponse.json({ user, preservedExternalWallet: true }),
          setCookie
        );
      }

      const updated = await store.linkAccountToSession({
        sessionId: sid,
        // Never trust client-supplied email for founder/identity checks; only store CDP-verified email
        email: verifiedCdpEmail ?? null,
        walletAddress: body.walletAddress ?? null,
        authProvider: verifiedEndUserId
          ? "coinbase-cdp-verified"
          : verifiedExternalOwnership
            ? "external-ed25519-verified"
            : (body.authProvider ?? null),
        rebindByVerifiedWallet: Boolean(verifiedEndUserId || verifiedExternalOwnership),
      });

      // Attach verified wallet to an existing Gaian Production user automatically
      if (
        (verifiedEndUserId || verifiedExternalOwnership) &&
        (updated.authProvider === "coinbase-cdp-verified" ||
          updated.authProvider === "external-ed25519-verified") &&
        updated.gaianProdUserId &&
        body.walletAddress &&
        process.env.GAIAN_PROD_API_KEY?.trim() &&
        process.env.GAIAN_PROD_API_SECRET?.trim()
      ) {
        try {
          const { GaianClient } = await import("@gaian-network/sdk");
          const client = new GaianClient({
            apiKey: process.env.GAIAN_PROD_API_KEY.trim(),
            secretKey: process.env.GAIAN_PROD_API_SECRET.trim(),
            environment: "production",
          });
          const existing = await client.listWallets({ userId: updated.gaianProdUserId });
          const hasWallet = (existing.data ?? []).some((w) => w.address === body.walletAddress);
          if (!hasWallet) {
            await client.createWallet({
              userId: updated.gaianProdUserId,
              address: body.walletAddress,
              chain: "solana",
            });
          }
        } catch {
          // non-blocking if wallet already linked or transient network error
        }
      }

      return attachCookie(NextResponse.json({ user: updated }), setCookie);
    }

    if (body.action === "create") {
      if (
        !body.idempotencyKey ||
        !body.provider ||
        !body.recipientName ||
        !body.maskedIdentifier ||
        !Number.isFinite(body.amountThb)
      ) {
        return NextResponse.json(
          { error: "Missing required order fields." },
          { status: 400 }
        );
      }

      const env = parseEnv(body.environment);
      const qrHash = hashMatchValue(body.rawQr || `${body.recipientName}:${body.amountThb}`);
      const res = await store.createOrderIdempotent({
        userId: user.id,
        idempotencyKey: body.idempotencyKey,
        environment: env,
        provider: body.provider,
        providerOrderId: body.providerOrderId ?? null,
        walletAddress: user.walletAddress ?? null,
        recipientName: body.recipientName,
        maskedIdentifier: body.maskedIdentifier,
        qrHash,
        amountThb: Number(body.amountThb),
        settlementUsdc: Number(body.settlementUsdc ?? 0),
        feeUsdc: Number(body.feeUsdc ?? 0),
        fxRate: Number(body.fxRate ?? 33.8),
        status: body.status ?? "SUBMITTING",
        tenantAllowanceUsd: env === "production" ? getProductionLimits().globalCapUsd : null,
      });

      if (!res.created) {
        return attachCookie(
          NextResponse.json(
            {
              error: "Duplicate payment prevented by server idempotency key.",
              duplicate: true,
              order: res.order,
            },
            { status: 409 }
          ),
          setCookie
        );
      }

      return attachCookie(NextResponse.json({ order: res.order }), setCookie);
    }

    if (body.action === "transition") {
      if (!body.orderId || !body.toStatus) {
        return NextResponse.json(
          { error: "orderId and toStatus are required." },
          { status: 400 }
        );
      }
      const updated = await store.transitionOrder({
        orderId: body.orderId,
        userId: user.id,
        toStatus: body.toStatus,
        providerOrderId: body.providerOrderId ?? null,
        onChainTxSig: body.onChainTxSig ?? null,
        refundStatus: body.refundStatus,
        refundTxSig: body.refundTxSig ?? null,
        errorMessage: body.errorMessage ?? null,
        note: body.note,
      });
      return attachCookie(NextResponse.json({ order: updated }), setCookie);
    }

    return NextResponse.json({ error: "Unknown orders action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Order store error" },
      { status: 500 }
    );
  }
}
