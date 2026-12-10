import { NextResponse } from "next/server";
import { GaianClient } from "@gaian-network/sdk";
import { getBahtFlowStore } from "@/lib/db/store";
import { getProductionReadinessStatus } from "@/lib/providers/gaian-production";
import {
  GuardError,
  checkSameOrigin,
  isSolanaAddress,
  newSession,
  readJsonBody,
  readSession,
} from "@/lib/sandbox-guard";

export const runtime = "nodejs";

function attachCookie(res: NextResponse, cookie: string | null): NextResponse {
  if (cookie) res.headers.append("Set-Cookie", cookie);
  return res;
}

function getProdOnboardingClient(): GaianClient {
  const apiKey = process.env.GAIAN_PROD_API_KEY?.trim();
  const secretKey = process.env.GAIAN_PROD_API_SECRET?.trim();
  if (!apiKey || !secretKey) {
    throw new Error("Gaian production API keys are not configured on this server.");
  }
  return new GaianClient({
    apiKey,
    secretKey,
    environment: "production",
  });
}

async function resolveOrRegisterGaianUser(params: {
  client: GaianClient;
  bahtFlowUserId: string;
  existingGaianUserId: string | null;
  walletAddress?: string | null;
}): Promise<string> {
  const store = getBahtFlowStore();

  if (params.existingGaianUserId) {
    if (params.walletAddress && isSolanaAddress(params.walletAddress)) {
      try {
        const walletsRes = await params.client.listWallets({ userId: params.existingGaianUserId });
        const hasWallet = (walletsRes.data ?? []).some(
          (w) => w.address === params.walletAddress
        );
        if (!hasWallet) {
          await params.client.createWallet({
            userId: params.existingGaianUserId,
            address: params.walletAddress,
            chain: "solana",
          });
        }
      } catch {
        // wallet may already be attached or transient lookup error
      }
    }
    return params.existingGaianUserId;
  }

  // Try lookup by wallet first if a Solana address is provided
  if (params.walletAddress && isSolanaAddress(params.walletAddress)) {
    try {
      const found = await params.client.getUserByWallet({
        walletAddress: params.walletAddress,
      });
      if (found.data?.id) {
        await store.setGaianProdUserId(params.bahtFlowUserId, found.data.id);
        return found.data.id;
      }
    } catch {
      // User not found by wallet yet -> create new user below
    }
  }

  const created = await params.client.createUser({});
  const gaianUserId = created.data?.userId;
  if (!gaianUserId) {
    throw new Error("Failed to create Gaian user.");
  }
  await store.setGaianProdUserId(params.bahtFlowUserId, gaianUserId);

  if (params.walletAddress && isSolanaAddress(params.walletAddress)) {
    await params.client.createWallet({
      userId: gaianUserId,
      address: params.walletAddress,
      chain: "solana",
    });
  }

  return gaianUserId;
}

export async function GET(request: Request) {
  let sid = readSession(request);
  let setCookie: string | null = null;
  if (!sid) {
    const created = newSession();
    sid = created.sid;
    setCookie = created.cookie;
  }

  const readiness = getProductionReadinessStatus();
  const store = getBahtFlowStore();
  const user = await store.resolveOrCreateUserForSession(sid);

  if (!readiness.gaianProdConfigured) {
    return attachCookie(
      NextResponse.json({
        prodKeysConfigured: false,
        productionPaymentsEnabled: readiness.productionEnabled,
        maxPilotThb: readiness.maxPilotThb,
        gaianUserId: null,
        kycStatus: "NOT_CONFIGURED",
        thMarketStatus: "NOT_STARTED",
      }),
      setCookie
    );
  }

  if (!user.gaianProdUserId) {
    return attachCookie(
      NextResponse.json({
        prodKeysConfigured: true,
        productionPaymentsEnabled: readiness.productionEnabled,
        maxPilotThb: readiness.maxPilotThb,
        gaianUserId: null,
        kycStatus: "NOT_STARTED",
        thMarketStatus: "NOT_STARTED",
      }),
      setCookie
    );
  }

  try {
    const client = getProdOnboardingClient();
    const [uRes, mRes] = await Promise.all([
      client.getUserById({ userId: user.gaianProdUserId }),
      client.getMarkets({ userId: user.gaianProdUserId }),
    ]);
    const thMarket = mRes.data?.markets?.TH ?? { status: "NOT_STARTED" };

    return attachCookie(
      NextResponse.json({
        prodKeysConfigured: true,
        productionPaymentsEnabled: readiness.productionEnabled,
        maxPilotThb: readiness.maxPilotThb,
        gaianUserId: user.gaianProdUserId,
        kycStatus: uRes.data?.kycStatus ?? "NOT_STARTED",
        thMarketStatus: thMarket.status,
        rejectReason: thMarket.rejectReason ?? null,
        markets: mRes.data?.markets ?? {},
      }),
      setCookie
    );
  } catch (err) {
    return attachCookie(
      NextResponse.json(
        {
          prodKeysConfigured: true,
          productionPaymentsEnabled: readiness.productionEnabled,
          gaianUserId: user.gaianProdUserId,
          error: err instanceof Error ? err.message : "Failed to fetch Gaian status.",
        },
        { status: 500 }
      ),
      setCookie
    );
  }
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
  }

  let body: {
    action?: "ensureUserAndKycLink" | "previewQuote";
    walletAddress?: string;
    callbackUrl?: string;
    qrCode?: string;
    amountThb?: number;
  };
  try {
    body = await readJsonBody(request);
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
    const client = getProdOnboardingClient();

    if (body.action === "ensureUserAndKycLink") {
      const walletAddr = body.walletAddress || user.walletAddress;
      const gaianUserId = await resolveOrRegisterGaianUser({
        client,
        bahtFlowUserId: user.id,
        existingGaianUserId: user.gaianProdUserId,
        walletAddress: walletAddr,
      });

      const [uRes, mRes] = await Promise.all([
        client.getUserById({ userId: gaianUserId }),
        client.getMarkets({ userId: gaianUserId }),
      ]);
      const thMarket = mRes.data?.markets?.TH ?? { status: "NOT_STARTED" };

      let kycUrl: string | null = null;
      if (thMarket.status !== "APPROVED") {
        const linkRes = await client.generateKycLink({
          userId: gaianUserId,
          callbackUrl: body.callbackUrl || undefined,
        });
        kycUrl = linkRes.data?.url ?? null;
      }

      return attachCookie(
        NextResponse.json({
          gaianUserId,
          kycStatus: uRes.data?.kycStatus ?? "NOT_STARTED",
          thMarketStatus: thMarket.status,
          rejectReason: thMarket.rejectReason ?? null,
          kycUrl,
        }),
        setCookie
      );
    }

    if (body.action === "previewQuote") {
      // Strictly non-settling read-only production quote check (no placeOrder / no broadcast)
      if (!user.gaianProdUserId) {
        return NextResponse.json(
          { error: "Complete identity verification first." },
          { status: 400 }
        );
      }
      if (!body.qrCode || !Number.isFinite(body.amountThb)) {
        return NextResponse.json(
          { error: "qrCode and amountThb are required." },
          { status: 400 }
        );
      }
      const q = (await client.execute({
        method: "POST",
        endpoint: "/api/v2/quote",
        params: {
          qrString: body.qrCode,
          amount: Number(body.amountThb),
          chainId: 101,
          settlementCurrency: "USDC",
          userId: user.gaianProdUserId,
        },
      })) as { data: Record<string, unknown> };

      const qRaw = q.data as {
        quoteId?: string;
        settlementAmount?: number | string;
        settlementBaseUsd?: number | string;
        settlementCurrency?: string;
        exchangeRate?: string;
        protocolFeeUsd?: number | string;
        minimumFeeUsd?: number | string;
        tenantFeeUsd?: number | string;
        totalFeeUsd?: number | string;
        qrInfo?: {
          beneficiaryName?: string | null;
          detailedQrInfo?: { recipientName?: string | null; bankName?: string | null } | null;
        } | null;
      };
      const protocolFee = Number(qRaw.protocolFeeUsd ?? 0) || 0;
      const minFee = Number(qRaw.minimumFeeUsd ?? 0) || 0;
      const tenantFee = Number(qRaw.tenantFeeUsd ?? 0) || 0;
      const computedFeeUsd =
        Number(qRaw.totalFeeUsd ?? 0) ||
        Number((protocolFee + minFee + tenantFee).toFixed(6));
      const beneficiaryName =
        qRaw.qrInfo?.beneficiaryName ||
        qRaw.qrInfo?.detailedQrInfo?.recipientName ||
        null;

      return attachCookie(
        NextResponse.json({
          environment: "production-readonly",
          quote: {
            ...qRaw,
            feeUsd: computedFeeUsd,
            settlementBaseUsd: Number(qRaw.settlementBaseUsd ?? 0) || 0,
            beneficiaryName,
          },
        }),
        setCookie
      );
    }

    return NextResponse.json({ error: "Unsupported onboarding action." }, { status: 400 });
  } catch (err) {
    return attachCookie(
      NextResponse.json(
        { error: err instanceof Error ? err.message : "Gaian onboarding error" },
        { status: 500 }
      ),
      setCookie
    );
  }
}
