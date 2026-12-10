import crypto from "crypto";
import { NextResponse } from "next/server";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import { getBahtFlowStore } from "@/lib/db/store";
import { parseThaiPromptPayQr } from "@/lib/promptpay";
import { reconcileProductionOrder } from "@/lib/reconciliation";
import {
  KoraSolanaSponsor,
  SOLANA_MAINNET_USDC_MINT,
  SOLANA_MAINNET_USDT_MINT,
  prepareDirectMainnetUsdcTransfer,
  verifyDirectUsdcTransferTx,
  verifySponsoredUsdcTransferTx,
} from "@/lib/gas-sponsor/candide-kora";
import {
  DEFAULT_FALLBACK_FX_RATE,
  assertNoConcurrentInFlightOrder,
  assertPublicProductionAuthorized,
  createGaianProductionClient,
  createGaianReadOnlyProductionClient,
  getProductionLimits,
  getProductionReadinessStatus,
} from "@/lib/providers/gaian-production";
import {
  GuardError,
  checkSameOrigin,
  isQrPayload,
  isSolanaSignature,
  isUuid,
  orderToken,
  quoteToken,
  readJsonBody,
  readSession,
  verifyToken,
} from "@/lib/sandbox-guard";

export const runtime = "nodejs";

const koraMainnetSponsor = new KoraSolanaSponsor({ network: "mainnet" });

function hashQr(qr: string): string {
  return crypto.createHash("sha256").update(qr).digest("hex").slice(0, 16);
}

interface ProductionRequestBody {
  action?:
    | "quote"
    | "placeOrder"
    | "prepareGasless"
    | "submitGasless"
    | "verifyOrder"
    | "getOrderStatus"
    | "preflightFee";
  qrCode?: string;
  amountThb?: number;
  quoteId?: string;
  quoteToken?: string;
  orderId?: string;
  orderToken?: string;
  transactionHash?: string;
  partiallySignedTransaction?: string;
  settlementCurrency?: "USDC" | "USDT";
  preferredGasMethod?: "direct-sol" | "candide-kora";
}

interface LiveThFxSnapshot {
  rate: number | null;
  source: "gaian-indicative" | "gaian-cached-stale" | "unavailable";
  capturedAt: string | null;
  indicativeOnly: boolean;
}

let cachedThFx: { rate: number; capturedAt: string | null; expiresAt: number } | null = null;

async function getLiveThFxRate(): Promise<LiveThFxSnapshot> {
  if (cachedThFx && cachedThFx.expiresAt > Date.now()) {
    return {
      rate: cachedThFx.rate,
      source: "gaian-indicative",
      capturedAt: cachedThFx.capturedAt,
      indicativeOnly: true,
    };
  }
  try {
    const roClient = createGaianReadOnlyProductionClient();
    const res = (await roClient.execute({
      method: "GET",
      endpoint: "/api/v2/exchange-rate",
      params: { country: "TH" },
    })) as {
      data?: {
        indicativeOnly?: boolean;
        rates?: Array<{ country?: string; exchangeRate?: string; capturedAt?: string }>;
      };
    };
    const th = (res.data?.rates ?? []).find((r) => r.country === "TH");
    const parsed = Number.parseFloat(th?.exchangeRate || "");
    if (Number.isFinite(parsed) && parsed > 10) {
      const capturedAt = th?.capturedAt ?? new Date().toISOString();
      cachedThFx = { rate: parsed, capturedAt, expiresAt: Date.now() + 60_000 };
      return {
        rate: parsed,
        source: "gaian-indicative",
        capturedAt,
        indicativeOnly: res.data?.indicativeOnly ?? true,
      };
    }
  } catch {
    // Fall through to stale cache or unavailable state
  }
  if (cachedThFx) {
    return {
      rate: cachedThFx.rate,
      source: "gaian-cached-stale",
      capturedAt: cachedThFx.capturedAt,
      indicativeOnly: true,
    };
  }
  return {
    rate: null,
    source: "unavailable",
    capturedAt: null,
    indicativeOnly: true,
  };
}

export async function GET() {
  const fx = await getLiveThFxRate();
  const effectiveFxForReadiness = fx.rate ?? DEFAULT_FALLBACK_FX_RATE;
  const readiness = getProductionReadinessStatus(process.env, effectiveFxForReadiness);
  let tenantUsedUsd = 0;
  try {
    tenantUsedUsd = await getBahtFlowStore().getGlobalProductionVolumeUsd();
  } catch {
    // non-blocking
  }
  return NextResponse.json({
    ...readiness,
    liveFxRate: fx.rate,
    fxSource: fx.source,
    fxCapturedAt: fx.capturedAt,
    fxIndicativeOnly: fx.indicativeOnly,
    fxPair: "USDC/THB",
    tenantAllowanceUsd: readiness.globalCapUsd,
    tenantUsedUsd: Number(tenantUsedUsd.toFixed(6)),
    tenantRemainingUsd: Number(Math.max(0, readiness.globalCapUsd - tenantUsedUsd).toFixed(6)),
    network: "solana-mainnet",
    supportedAsset: "USDC",
    usdcMint: SOLANA_MAINNET_USDC_MINT,
  });
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json(
      { error: "Cross-origin production requests are blocked." },
      { status: 403 }
    );
  }

  const sid = readSession(request);
  if (!sid) {
    return NextResponse.json(
      { error: "Authenticated session required." },
      { status: 401 }
    );
  }

  let body: ProductionRequestBody;
  try {
    body = await readJsonBody<ProductionRequestBody>(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const store = getBahtFlowStore();
  const user = await store.resolveOrCreateUserForSession(sid);

  // Allow read-only status polling & automatic reconciliation even when production broadcasts are paused
  if (body.action === "getOrderStatus") {
    if (!isUuid(body.orderId)) {
      return NextResponse.json({ error: "Valid orderId required." }, { status: 400 });
    }
    let roClient;
    try {
      roClient = createGaianReadOnlyProductionClient();
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Gaian production API keys are not configured." },
        { status: 503 }
      );
    }

    const matchingOrder = await store.getOrderByProviderOrderId(user.id, body.orderId);
    if (matchingOrder) {
      try {
        const reconciled = await reconcileProductionOrder({
          store,
          user,
          order: matchingOrder,
          sessionId: sid,
        });
        const st = await roClient.getOrderStatus({ orderId: body.orderId });
        return NextResponse.json({
          status: st.data,
          order: reconciled.order,
          activitySynced: reconciled.activitySynced,
        });
      } catch {
        // Fallback to raw status fetch below
      }
    }

    const st = await roClient.getOrderStatus({ orderId: body.orderId });
    return NextResponse.json({ status: st.data });
  }

  // Allow verifyOrder even if kill-switch was turned off right after an on-chain broadcast
  if (body.action === "verifyOrder") {
    if (!isUuid(body.orderId) || !isSolanaSignature(body.transactionHash)) {
      return NextResponse.json(
        { error: "Valid orderId and Solana transaction signature required." },
        { status: 400 }
      );
    }
    try {
      const roClient = createGaianReadOnlyProductionClient();
      const verified = await roClient.verifyOrder({
        orderId: body.orderId,
        transactionHash: body.transactionHash,
      });
      const matchingOrder = await store.getOrderByProviderOrderId(user.id, body.orderId);
      if (matchingOrder) {
        if (!matchingOrder.onChainTxSig) {
          await store.transitionOrder({
            orderId: matchingOrder.orderId,
            userId: user.id,
            toStatus: "ONCHAIN_CONFIRMED",
            onChainTxSig: body.transactionHash,
            note: "Recorded on-chain tx during verifyOrder",
          });
        }
        await reconcileProductionOrder({
          store,
          user,
          order: { ...matchingOrder, onChainTxSig: matchingOrder.onChainTxSig || body.transactionHash },
          sessionId: sid,
        });
      }
      return NextResponse.json({ verified: verified.data });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to verify deposit with Gaian." },
        { status: 500 }
      );
    }
  }

  const fxSnapshot = await getLiveThFxRate();
  const liveFxRate = fxSnapshot.rate ?? DEFAULT_FALLBACK_FX_RATE;
  const limits = getProductionLimits(process.env, liveFxRate);
  const dailySinceMs = Date.now() - 24 * 60 * 60 * 1000;
  const dailySpentThb =
    limits.dailyUserCapThb !== null && (body.action === "quote" || body.action === "placeOrder")
      ? await store.getUserDailyProductionVolumeThb(user.id, dailySinceMs)
      : undefined;
  const globalSpentUsd =
    body.action === "quote" || body.action === "placeOrder"
      ? await store.getGlobalProductionVolumeUsd()
      : undefined;

  try {
    const checkAmount =
      body.action === "quote" || body.action === "placeOrder"
        ? Number(body.amountThb ?? 0)
        : limits.minThb;
    assertPublicProductionAuthorized({
      amountThb: checkAmount,
      user,
      dailySpentThb,
      globalSpentUsd,
      liveFxRate,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Production payment not authorized." },
      { status: 403 }
    );
  }

  // Per-order concurrency guard: prevent overlapping in-flight orders while allowing
  // sequential payments and allowing prepareGasless/submitGasless for the matching SUBMITTING order.
  if (
    body.action === "quote" ||
    body.action === "placeOrder" ||
    body.action === "prepareGasless" ||
    body.action === "submitGasless"
  ) {
    try {
      const existingProdOrders = await store.listOrders(user.id, "production");
      const allowMatchingId =
        body.action === "prepareGasless" || body.action === "submitGasless"
          ? body.orderId ?? null
          : null;
      assertNoConcurrentInFlightOrder(existingProdOrders, allowMatchingId);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "An active payment is already in progress." },
        { status: 409 }
      );
    }
  }

  try {
    const client = createGaianProductionClient();

    if (body.action === "preflightFee") {
      try {
        const payer = await koraMainnetSponsor.getPayerInfo();
        const est = await koraMainnetSponsor.prepareSponsoredTransfer({
          chainId: 101,
          tokenMintOrAddress: SOLANA_MAINNET_USDC_MINT,
          userAddress: user.walletAddress!,
          depositAddress: payer.payment_address,
          amountBaseUnits: "3200000",
        });
        return NextResponse.json({
          ataExists: true,
          estimatedFeeUsdc: est.estimatedUserFeeUsdc,
          feePayerAddress: est.feePayerAddress,
        });
      } catch (err) {
        return NextResponse.json({
          ataExists: false,
          estimatedFeeUsdc: null,
          reason: err instanceof Error ? err.message : "Mainnet USDC ATA not initialized yet.",
        });
      }
    }

    if (body.action === "quote") {
      if (!isQrPayload(body.qrCode)) {
        return NextResponse.json({ error: "Valid PromptPay QR required." }, { status: 400 });
      }
      const parsed = parseThaiPromptPayQr(body.qrCode);
      if (!parsed.validCrc || !parsed.isThailandThb) {
        return NextResponse.json(
          { error: parsed.errors?.[0] || "Invalid Thailand PromptPay QR." },
          { status: 400 }
        );
      }
      const amountThb = Number(body.amountThb ?? parsed.amountThb ?? 0);
      assertPublicProductionAuthorized({ amountThb, user, dailySpentThb, globalSpentUsd, liveFxRate });

      // Gate on Thailand market approval per Gaian v2 KYC guide
      const marketsRes = await client.getMarkets({ userId: user.gaianProdUserId! });
      const thStatus = marketsRes.data?.markets?.TH?.status;
      if (thStatus !== "APPROVED") {
        return NextResponse.json(
          {
            error: `Thailand payment verification is ${thStatus || "NOT_STARTED"}. Complete identity verification in Wallet first.`,
          },
          { status: 403 }
        );
      }

      let q: {
        data?: {
          quoteId?: string;
          settlementAmount?: number | string;
          settlementBaseUsd?: number | string;
          settlementCurrency?: string;
          exchangeRate?: string;
          protocolFeeUsd?: number | string;
          minimumFeeUsd?: number | string;
          tenantFeeUsd?: number | string;
          totalFeeUsd?: number | string;
          depositAddress?: string;
          qrInfo?: {
            beneficiaryName?: string | null;
            detailedQrInfo?: { recipientName?: string | null } | null;
          } | null;
        };
      };
      const requestedCurrency = body.settlementCurrency === "USDT" ? "USDT" : "USDC";
      try {
        q = (await client.execute({
          method: "POST",
          endpoint: "/api/v2/quote",
          params: {
            qrString: body.qrCode,
            amount: amountThb,
            chainId: 101,
            settlementCurrency: requestedCurrency,
            userId: user.gaianProdUserId!,
            fromAddress: user.walletAddress!,
          },
        })) as typeof q;
      } catch (quoteErr) {
        const rawMsg =
          quoteErr instanceof Error ? quoteErr.message : "Could not get a quote from PromptPay.";
        const minMatch = rawMsg.match(/greater than\s*\$?([0-9.]+)/i);
        if (minMatch) {
          const minUsd = Number.parseFloat(minMatch[1]);
          const approxThb = Number.isFinite(minUsd)
            ? Math.ceil((minUsd + 0.0001) * liveFxRate)
            : limits.minThb;
          return NextResponse.json(
            {
              error: `PromptPay currently supports payments above $${minUsd.toFixed(2)} USD (about ฿${approxThb} THB at the current rate). Please enter a higher amount.`,
            },
            { status: 400 }
          );
        }
        return NextResponse.json({ error: rawMsg }, { status: 400 });
      }
      const qData = q.data;
      const settlementAmountNum = Number(qData?.settlementAmount ?? 0);
      if (!qData?.quoteId || !Number.isFinite(settlementAmountNum) || settlementAmountNum <= 0) {
        return NextResponse.json({ error: "Invalid production quote from Gaian." }, { status: 502 });
      }
      const feeUsd =
        Number(qData.totalFeeUsd ?? 0) ||
        Number(
          (
            (Number(qData.protocolFeeUsd ?? 0) || 0) +
            (Number(qData.minimumFeeUsd ?? 0) || 0) +
            (Number(qData.tenantFeeUsd ?? 0) || 0)
          ).toFixed(6)
        );
      const settlementBaseUsd =
        Number(qData.settlementBaseUsd ?? 0) ||
        Math.max(0, Number((settlementAmountNum - feeUsd).toFixed(6)));
      const beneficiaryName =
        qData.qrInfo?.beneficiaryName ||
        qData.qrInfo?.detailedQrInfo?.recipientName ||
        null;
      const boundQuoteKey = `${qData.quoteId}:${amountThb}:${hashQr(body.qrCode)}`;
      return NextResponse.json({
        quote: {
          quoteId: qData.quoteId,
          settlementAmount: settlementAmountNum,
          settlementBaseUsd,
          settlementCurrency: qData.settlementCurrency || "USDC",
          fxRate: Number.parseFloat(qData.exchangeRate || "0") || 0,
          feeUsd,
          beneficiaryName,
          depositAddress: qData.depositAddress ?? "",
          quoteToken: quoteToken(sid, boundQuoteKey),
        },
      });
    }

    if (body.action === "placeOrder") {
      if (!isUuid(body.quoteId) || !isQrPayload(body.qrCode)) {
        return NextResponse.json({ error: "Valid quoteId and qrCode required." }, { status: 400 });
      }
      const amountThb = Number(body.amountThb ?? 0);
      assertPublicProductionAuthorized({ amountThb, user, dailySpentThb, globalSpentUsd, liveFxRate });
      const expectedQuoteToken = quoteToken(
        sid,
        `${body.quoteId}:${amountThb}:${hashQr(body.qrCode)}`
      );
      if (!verifyToken(expectedQuoteToken, body.quoteToken)) {
        return NextResponse.json(
          { error: "Invalid, expired, or mismatched quoteToken." },
          { status: 403 }
        );
      }

      const ord = await client.placeOrder({ quoteId: body.quoteId });
      const oData = ord.data as {
        orderId?: string;
        depositAddress?: string;
        settlementAmount?: number | string;
        settlementCurrency?: string;
      };
      const settlementAmountNum = Number(oData?.settlementAmount ?? 0);
      if (!oData?.orderId || !oData?.depositAddress || !Number.isFinite(settlementAmountNum) || settlementAmountNum <= 0) {
        return NextResponse.json({ error: "Failed to create Gaian production order." }, { status: 502 });
      }
      const boundOrderKey = `${oData.orderId}:${oData.depositAddress}:${settlementAmountNum}`;
      return NextResponse.json({
        order: {
          orderId: oData.orderId,
          depositAddress: oData.depositAddress,
          settlementAmount: settlementAmountNum,
          settlementCurrency: oData.settlementCurrency || "USDC",
          orderToken: orderToken(sid, boundOrderKey),
        },
      });
    }

    if (body.action === "prepareGasless") {
      if (!isUuid(body.orderId)) {
        return NextResponse.json({ error: "Valid orderId required." }, { status: 403 });
      }
      const ordStatus = await client.getOrderStatus({ orderId: body.orderId });
      const oData = ordStatus.data;
      const settlementAmountNum = Number(oData?.settlementAmount ?? 0);
      if (!oData?.depositAddress || !Number.isFinite(settlementAmountNum) || settlementAmountNum <= 0) {
        return NextResponse.json({ error: "Could not resolve production order deposit." }, { status: 502 });
      }
      const expectedOrderToken = orderToken(
        sid,
        `${body.orderId}:${oData.depositAddress}:${settlementAmountNum}`
      );
      const matchingOrder = await store.getOrderByProviderOrderId(user.id, body.orderId);
      const matchingSubmittingOrder =
        matchingOrder && matchingOrder.status === "SUBMITTING" && !matchingOrder.onChainTxSig
          ? matchingOrder
          : null;
      const hasValidToken = Boolean(body.orderToken && verifyToken(expectedOrderToken, body.orderToken));
      if (!hasValidToken && !matchingSubmittingOrder) {
        return NextResponse.json({ error: "Invalid or tampered orderToken." }, { status: 403 });
      }
      if (oData.status !== 1) {
        return NextResponse.json(
          { error: `Order ${body.orderId} is no longer awaiting deposit (status ${oData.status}: ${oData.statusLabel}).` },
          { status: 409 }
        );
      }

      const tokenMint =
        oData.settlementCurrency?.toUpperCase() === "USDT"
          ? SOLANA_MAINNET_USDT_MINT
          : SOLANA_MAINNET_USDC_MINT;
      const amountBaseUnits = BigInt(Math.round(settlementAmountNum * 1e6)).toString();
      const rpcUrl = process.env.SOLANA_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com";
      const conn = new Connection(rpcUrl, "confirmed");
      const solLamports = await conn.getBalance(new PublicKey(user.walletAddress!), "confirmed");
      const useDirectSol =
        body.preferredGasMethod === "candide-kora" ? false : solLamports >= 2_500_000;

      if (useDirectSol) {
        const directPrepared = await prepareDirectMainnetUsdcTransfer({
          rpcUrl,
          userAddress: user.walletAddress!,
          depositAddress: oData.depositAddress,
          amountBaseUnits,
          tokenMint,
        });
        return NextResponse.json({
          prepared: directPrepared,
          gasMethod: "direct-sol",
          orderToken: expectedOrderToken,
        });
      }

      const koraPrepared = await koraMainnetSponsor.prepareSponsoredTransfer({
        chainId: 101,
        tokenMintOrAddress: tokenMint,
        userAddress: user.walletAddress!,
        depositAddress: oData.depositAddress,
        amountBaseUnits,
      });
      return NextResponse.json({
        prepared: { ...koraPrepared, gasMethod: "candide-kora" },
        gasMethod: "candide-kora",
        orderToken: expectedOrderToken,
      });
    }

    if (body.action === "submitGasless") {
      if (!isUuid(body.orderId) || !body.orderToken || !body.partiallySignedTransaction) {
        return NextResponse.json(
          { error: "Valid orderId, orderToken, and partiallySignedTransaction required." },
          { status: 400 }
        );
      }
      const ordStatus = await client.getOrderStatus({ orderId: body.orderId });
      const oData = ordStatus.data;
      const settlementAmountNum = Number(oData?.settlementAmount ?? 0);
      if (!oData?.depositAddress || !Number.isFinite(settlementAmountNum) || settlementAmountNum <= 0) {
        return NextResponse.json({ error: "Could not resolve production order deposit." }, { status: 502 });
      }
      const expectedOrderToken = orderToken(
        sid,
        `${body.orderId}:${oData.depositAddress}:${settlementAmountNum}`
      );
      if (!verifyToken(expectedOrderToken, body.orderToken)) {
        return NextResponse.json({ error: "Invalid or tampered orderToken." }, { status: 403 });
      }

      const tokenMint =
        oData.settlementCurrency?.toUpperCase() === "USDT"
          ? SOLANA_MAINNET_USDT_MINT
          : SOLANA_MAINNET_USDC_MINT;
      const expectedSettlementBaseUnits = BigInt(Math.round(settlementAmountNum * 1e6));
      const rawTx = Buffer.from(body.partiallySignedTransaction, "base64");
      const parsedTx = Transaction.from(rawTx);
      const isDirectUserFeePayer = parsedTx.feePayer?.toBase58() === user.walletAddress;

      let submission: {
        sponsorId: string;
        onChainTxHash: string;
        feePayerAddress: string;
      };

      if (isDirectUserFeePayer) {
        verifyDirectUsdcTransferTx({
          signedBase64: body.partiallySignedTransaction,
          expectedUserAddress: user.walletAddress!,
          expectedDepositAddress: oData.depositAddress,
          expectedTokenMint: tokenMint,
          expectedSettlementBaseUnits,
        });
        const rpcUrl = process.env.SOLANA_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com";
        const conn = new Connection(rpcUrl, "confirmed");
        const sig = await conn.sendRawTransaction(rawTx, { skipPreflight: false });
        try {
          await conn.confirmTransaction(sig, "confirmed");
        } catch {
          // Non-blocking: tx was broadcast; reconciler will verify once confirmed
        }
        submission = {
          sponsorId: "direct-sol-mainnet",
          onChainTxHash: sig,
          feePayerAddress: user.walletAddress!,
        };
      } else {
        const payerInfo = await koraMainnetSponsor.getPayerInfo();
        verifySponsoredUsdcTransferTx({
          partiallySignedBase64: body.partiallySignedTransaction,
          expectedFeePayer: payerInfo.signer_address,
          expectedKoraPaymentAddress: payerInfo.payment_address,
          expectedUserAddress: user.walletAddress!,
          expectedDepositAddress: oData.depositAddress,
          expectedTokenMint: tokenMint,
          expectedSettlementBaseUnits,
        });

        const koraSub = await koraMainnetSponsor.submitPartiallySigned(
          body.partiallySignedTransaction
        );
        submission = {
          sponsorId: koraSub.sponsorId,
          onChainTxHash: koraSub.onChainTxHash,
          feePayerAddress: koraSub.feePayerAddress,
        };
      }

      // Immediately persist onChainTxSig & kick off automatic Gaian deposit verification
      // so the order never stalls even if the user closes their browser right after signing.
      let reconciledOrder = null;
      const matchingOrder = await store.getOrderByProviderOrderId(user.id, body.orderId);
      if (matchingOrder) {
        const confirmedOrder = await store.transitionOrder({
          orderId: matchingOrder.orderId,
          userId: user.id,
          toStatus: "ONCHAIN_CONFIRMED",
          onChainTxSig: submission.onChainTxHash,
          note: `Broadcast via ${submission.sponsorId}`,
        });
        try {
          const rec = await reconcileProductionOrder({
            store,
            user,
            order: confirmedOrder,
            sessionId: sid,
          });
          reconciledOrder = rec.order;
        } catch {
          reconciledOrder = confirmedOrder;
        }
      }

      return NextResponse.json({ submission, order: reconciledOrder });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    console.error("[gaian/production] error on action:", body.action, err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Production route error." },
      { status: 500 }
    );
  }
}
