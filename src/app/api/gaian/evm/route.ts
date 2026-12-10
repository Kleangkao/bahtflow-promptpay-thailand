import crypto from "crypto";
import { NextResponse } from "next/server";
import { getBahtFlowStore } from "@/lib/db/store";
import { parseThaiPromptPayQr } from "@/lib/promptpay";
import { resolveRecipientIdentity } from "@/lib/recipient-identity";
import {
  DIRECT_EVM_SPECS,
  decimalAmountToBaseUnits,
  encodeErc20TransferCalldata,
  estimateDirectEvmTransferGas,
  isEvmDirectAuthorizedForUser,
  isEvmDirectExecutionEnabled,
  verifyOnChainEvmTransfer,
  type DirectEvmSettlementChain,
} from "@/lib/payments/evm-direct";
import { fetchEvmMultiChainBalances } from "@/lib/payments/crosschain-router";
import {
  DEFAULT_FALLBACK_FX_RATE,
  assertNoConcurrentInFlightOrder,
  assertPublicProductionAuthorized,
  createGaianProductionClient,
  createGaianReadOnlyProductionClient,
  getProductionLimits,
} from "@/lib/providers/gaian-production";
import { reconcileProductionOrder } from "@/lib/reconciliation";
import {
  GuardError,
  checkSameOrigin,
  isEvmAddress,
  isQrPayload,
  isUuid,
  orderToken,
  quoteToken,
  readJsonBody,
  readSession,
  verifyToken,
} from "@/lib/sandbox-guard";

export const runtime = "nodejs";

function hashQr(qr: string): string {
  return crypto.createHash("sha256").update(qr).digest("hex").slice(0, 16);
}

function isEvmTxHash(val: unknown): val is string {
  return typeof val === "string" && /^0x[a-fA-F0-9]{64}$/.test(val.trim());
}

export async function GET() {
  return NextResponse.json({
    evmDirectExecutionEnabled: isEvmDirectExecutionEnabled(),
    supportedChains: Object.values(DIRECT_EVM_SPECS).map((s) => ({
      chain: s.chain,
      chainId: s.chainId,
      chainName: s.chainName,
      currency: s.currency,
      contractAddress: s.contractAddress,
      decimals: s.decimals,
      nativeGasSymbol: s.nativeGasSymbol,
      requiredConfirmations: s.requiredConfirmations,
    })),
  });
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
  }

  const sid = readSession(request);
  if (!sid) {
    return NextResponse.json({ error: "Authenticated session required." }, { status: 401 });
  }

  let body: {
    action?: "quote" | "prepareDirectEvm" | "submitAndTrackEvm" | "reconcileEvmOrder";
    chain?: DirectEvmSettlementChain;
    evmAddress?: string;
    qrCode?: string;
    amountThb?: number;
    quoteId?: string;
    quoteToken?: string;
    orderId?: string;
    orderToken?: string;
    txHash?: string;
  };

  try {
    body = await readJsonBody(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const chain: DirectEvmSettlementChain = body.chain === "bsc" ? "bsc" : "base";
  const spec = DIRECT_EVM_SPECS[chain];
  const store = getBahtFlowStore();
  const user = await store.resolveOrCreateUserForSession(sid);

  // Read-only reconciliation works even when live EVM execution is gated
  if (body.action === "reconcileEvmOrder") {
    if (!isUuid(body.orderId)) {
      return NextResponse.json({ error: "Valid orderId required." }, { status: 400 });
    }
    const matchingOrder = await store.getOrderByProviderOrderId(user.id, body.orderId);
    if (!matchingOrder) {
      return NextResponse.json({ error: "Order not found for authenticated user." }, { status: 404 });
    }
    const reconciled = await reconcileProductionOrder({
      store,
      user,
      order: matchingOrder,
      sessionId: sid,
    });
    return NextResponse.json({ order: reconciled.order, activitySynced: reconciled.activitySynced });
  }

  if (!isEvmAddress(body.evmAddress)) {
    return NextResponse.json({ error: "Valid 0x EVM wallet address required." }, { status: 400 });
  }

  // Non-settling quote for Base USDC or BSC USDT
  if (body.action === "quote") {
    if (!isQrPayload(body.qrCode)) {
      return NextResponse.json({ error: "Valid PromptPay QR required." }, { status: 400 });
    }
    const parsed = parseThaiPromptPayQr(body.qrCode);
    if (!parsed.validCrc || !parsed.isThailandThb) {
      return NextResponse.json({ error: "Invalid Thailand PromptPay QR." }, { status: 400 });
    }
    const amountThb = Number(body.amountThb ?? parsed.amountThb ?? 0);
    if (!Number.isFinite(amountThb) || amountThb <= 0) {
      return NextResponse.json({ error: "Positive THB amount required." }, { status: 400 });
    }
    if (!user.gaianProdUserId) {
      return NextResponse.json(
        { error: "Complete identity verification before requesting a production EVM quote." },
        { status: 403 }
      );
    }

    const client = createGaianProductionClient();
    const q = (await client.execute({
      method: "POST",
      endpoint: "/api/v2/quote",
      params: {
        qrString: body.qrCode,
        amount: amountThb,
        chainId: spec.chainId,
        settlementCurrency: spec.currency,
        userId: user.gaianProdUserId,
        fromAddress: body.evmAddress,
      },
    })) as {
      data?: {
        quoteId?: string;
        settlementAmount?: string | number;
        exchangeRate?: string;
        protocolFeeUsd?: string | number;
        minimumFeeUsd?: string | number;
        depositAddress?: string;
      };
    };

    const qData = q.data;
    const settlementAmount = Number(qData?.settlementAmount ?? 0);
    if (!qData?.quoteId || !Number.isFinite(settlementAmount) || settlementAmount <= 0) {
      return NextResponse.json({ error: "Invalid EVM quote from Gaian." }, { status: 502 });
    }

    const boundKey = `evm:${chain}:${qData.quoteId}:${amountThb}:${hashQr(body.qrCode)}`;
    return NextResponse.json({
      evmDirectExecutionEnabled: isEvmDirectExecutionEnabled(),
      quote: {
        quoteId: qData.quoteId,
        chain,
        chainId: spec.chainId,
        settlementCurrency: spec.currency,
        contractAddress: spec.contractAddress,
        decimals: spec.decimals,
        settlementAmount,
        fxRate: Number.parseFloat(qData.exchangeRate || "0") || DEFAULT_FALLBACK_FX_RATE,
        feeUsd:
          (Number(qData.protocolFeeUsd ?? 0) || 0) + (Number(qData.minimumFeeUsd ?? 0) || 0),
        depositAddress: qData.depositAddress ?? null,
        quoteToken: quoteToken(sid, boundKey),
      },
    });
  }

  // Gate live EVM order placement & broadcast behind EVM_DIRECT_PAYMENTS_ENABLED or founder allowlist
  if (!isEvmDirectAuthorizedForUser(user)) {
    return NextResponse.json(
      {
        error:
          "Direct EVM execution (Base USDC / BSC USDT) is feature-gated until an authorized pilot confirms end-to-end settlement.",
        evmDirectExecutionEnabled: false,
      },
      { status: 503 }
    );
  }

  if (body.action === "prepareDirectEvm") {
    if (!isUuid(body.quoteId) || !isQrPayload(body.qrCode)) {
      return NextResponse.json({ error: "Valid quoteId and qrCode required." }, { status: 400 });
    }
    const amountThb = Number(body.amountThb ?? 0);
    const expectedToken = quoteToken(
      sid,
      `evm:${chain}:${body.quoteId}:${amountThb}:${hashQr(body.qrCode)}`
    );
    if (!verifyToken(expectedToken, body.quoteToken)) {
      return NextResponse.json({ error: "Invalid or expired EVM quoteToken." }, { status: 403 });
    }

    const globalSpentUsd = await store.getGlobalProductionVolumeUsd();
    const limits = getProductionLimits(process.env, DEFAULT_FALLBACK_FX_RATE);
    assertPublicProductionAuthorized({
      amountThb,
      user,
      globalSpentUsd,
      liveFxRate: DEFAULT_FALLBACK_FX_RATE,
    });
    const existingOrders = await store.listOrders(user.id, "production");
    assertNoConcurrentInFlightOrder(existingOrders, null);

    const client = createGaianProductionClient();
    const ord = await client.placeOrder({ quoteId: body.quoteId });
    const oData = ord.data as {
      orderId?: string;
      depositAddress?: string;
      settlementAmount?: string | number;
    };
    const settlementAmount = Number(oData?.settlementAmount ?? 0);
    if (!oData?.orderId || !isEvmAddress(oData?.depositAddress) || settlementAmount <= 0) {
      return NextResponse.json({ error: "Failed to place Gaian EVM order." }, { status: 502 });
    }

    const balances = await fetchEvmMultiChainBalances(body.evmAddress);
    const snap = balances.find((b) => b.chain === chain);
    if (!snap || snap.settlementTokenBalanceUi < settlementAmount) {
      return NextResponse.json(
        {
          error: `Insufficient ${spec.currency} on ${spec.chainName} (${snap?.settlementTokenBalanceUi.toFixed(4) ?? "0"} available, ${settlementAmount.toFixed(4)} needed).`,
        },
        { status: 400 }
      );
    }
    if (snap.nativeBalanceUi < spec.minRecommendedNativeGas) {
      return NextResponse.json(
        {
          error: `Insufficient ${spec.nativeGasSymbol} on ${spec.chainName} for gas (min ${spec.minRecommendedNativeGas} ${spec.nativeGasSymbol}).`,
        },
        { status: 400 }
      );
    }

    const gasEst = await estimateDirectEvmTransferGas({
      chain,
      fromAddress: body.evmAddress,
      depositAddress: oData.depositAddress,
      amountUi: settlementAmount,
    });
    const baseUnits = decimalAmountToBaseUnits(settlementAmount, spec.decimals);
    const calldata = encodeErc20TransferCalldata(oData.depositAddress, baseUnits);

    const parsed = parseThaiPromptPayQr(body.qrCode);
    await store.createOrderIdempotent({
      userId: user.id,
      idempotencyKey: body.quoteId,
      environment: "production",
      provider: `gaian-production-${chain}`,
      providerOrderId: oData.orderId,
      walletAddress: body.evmAddress,
      recipientName: parsed.merchantName || "PromptPay Recipient",
      maskedIdentifier: resolveRecipientIdentity({ parsed }).identifierLabel,
      qrHash: hashQr(body.qrCode),
      amountThb,
      settlementUsdc: settlementAmount,
      feeUsdc: 0,
      fxRate: DEFAULT_FALLBACK_FX_RATE,
      status: "SUBMITTING",
      tenantAllowanceUsd: limits.globalCapUsd,
    });

    const boundOrderKey = `evm:${chain}:${oData.orderId}:${oData.depositAddress}:${settlementAmount}`;
    return NextResponse.json({
      order: {
        orderId: oData.orderId,
        orderToken: orderToken(sid, boundOrderKey),
        depositAddress: oData.depositAddress,
        settlementAmount,
        currency: spec.currency,
      },
      txRequest: {
        chainId: spec.chainId,
        from: body.evmAddress,
        to: spec.contractAddress,
        data: calldata,
        value: "0x0",
        gasLimit: `0x${gasEst.gasLimit.toString(16)}`,
        estimatedNativeFee: gasEst.estimatedNativeFee,
      },
    });
  }

  if (body.action === "submitAndTrackEvm") {
    if (!isUuid(body.orderId) || !isEvmTxHash(body.txHash)) {
      return NextResponse.json({ error: "Valid orderId and 0x txHash required." }, { status: 400 });
    }
    const roClient = createGaianReadOnlyProductionClient();
    const ordStatus = await roClient.getOrderStatus({ orderId: body.orderId });
    const oData = ordStatus.data;
    if (!oData?.depositAddress) {
      return NextResponse.json({ error: "Gaian EVM order not found." }, { status: 404 });
    }
    const expectedAmount = Number(oData.settlementAmount);
    const boundOrderKey = `evm:${chain}:${body.orderId}:${oData.depositAddress}:${expectedAmount}`;
    if (!verifyToken(orderToken(sid, boundOrderKey), body.orderToken)) {
      return NextResponse.json({ error: "Invalid EVM orderToken." }, { status: 403 });
    }

    // 1. Independently verify the on-chain ERC-20 Transfer log & confirmation depth
    const verification = await verifyOnChainEvmTransfer({
      chain,
      txHash: body.txHash,
      expectedFromAddress: body.evmAddress,
      expectedDepositAddress: oData.depositAddress,
      expectedMinAmountUi: expectedAmount,
    });
    if (verification.pendingConfirmations) {
      return NextResponse.json(
        {
          pendingConfirmations: true,
          confirmations: verification.confirmations,
          requiredConfirmations: verification.requiredConfirmations,
          txHash: body.txHash,
        },
        { status: 202 }
      );
    }

    // 2. Atomic replay protection: the same EVM txHash can never settle multiple orders
    const nonceOk = await store.consumeNonce(
      `evm_tx:${chain}:${body.txHash.toLowerCase()}`,
      Date.now() + 365 * 24 * 60 * 60 * 1000
    );
    if (!nonceOk) {
      return NextResponse.json(
        { error: "This EVM transaction hash has already been used to settle an order." },
        { status: 409 }
      );
    }

    const matchingOrder = await store.getOrderByProviderOrderId(user.id, body.orderId);
    if (matchingOrder) {
      await store.transitionOrder({
        orderId: matchingOrder.orderId,
        userId: user.id,
        toStatus: "ONCHAIN_CONFIRMED",
        onChainTxSig: body.txHash,
        note: `EVM ${chain} Transfer verified (${verification.confirmations} confs)`,
      });
    }

    const verified = await roClient.verifyOrder({
      orderId: body.orderId,
      transactionHash: body.txHash,
    });
    return NextResponse.json({
      verified: verified.data,
      txHash: body.txHash,
      confirmations: verification.confirmations,
    });
  }

  return NextResponse.json({ error: "Unsupported EVM action." }, { status: 400 });
}
