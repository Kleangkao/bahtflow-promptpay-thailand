import { NextResponse } from "next/server";
import { parseThaiPromptPayQr } from "@/lib/promptpay";
import {
  GAIAN_SANDBOX_ROUTES,
  GaianSandboxProvider,
  isGaianSandboxConfigured,
} from "@/lib/providers/gaian-sandbox";
import { KoraSolanaSponsor } from "@/lib/gas-sponsor/candide-kora";
import {
  GuardError,
  assertProductionDisabled,
  checkAccessCode,
  checkSameOrigin,
  clientIp,
  isEvmAddress,
  isEvmTxHash,
  isQrPayload,
  isSolanaAddress,
  isSolanaSignature,
  isUuid,
  newSession,
  orderToken,
  quoteToken,
  rateLimit,
  readJsonBody,
  readSession,
  verifyToken,
} from "@/lib/sandbox-guard";

const gaianSandbox = new GaianSandboxProvider();
const koraSponsor = new KoraSolanaSponsor();
const ALLOWED_CHAIN_IDS = new Set(GAIAN_SANDBOX_ROUTES.map((r) => r.chainId));
const SOLANA_DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

interface SandboxRequestBody {
  action?:
    | "parseQr"
    | "quote"
    | "placeOrder"
    | "verifyOrder"
    | "getOrderStatus"
    | "prepareGasless"
    | "submitGasless"
    | "faucet";
  qrCode?: string;
  amountThb?: number;
  chainId?: number;
  tokenSymbol?: "USDC" | "USDT";
  fromAddress?: string;
  quoteId?: string;
  quoteToken?: string;
  orderId?: string;
  orderToken?: string;
  transactionHash?: string;
  walletAddress?: string;
  userAddress?: string;
  partiallySignedTransaction?: string;
  faucetMode?: "usdc_only" | "sol_and_usdc";
}

function attachCookie(res: NextResponse, cookie: string | null): NextResponse {
  if (cookie) res.headers.append("Set-Cookie", cookie);
  return res;
}

export async function POST(request: Request) {
  try {
    assertProductionDisabled();
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Production disabled." },
      { status: 503 }
    );
  }

  if (!isGaianSandboxConfigured()) {
    return NextResponse.json(
      {
        error:
          "Gaian Sandbox is not configured on this server. Use Simulated Demo mode or configure sandbox credentials in a protected preview.",
      },
      { status: 503 }
    );
  }

  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin sandbox requests are blocked." }, { status: 403 });
  }

  if (!checkAccessCode(request)) {
    return NextResponse.json(
      {
        code: "SANDBOX_ACCESS_REQUIRED",
        error: "Sandbox access code is required or invalid.",
      },
      { status: 401 }
    );
  }

  const ip = clientIp(request);
  let body: SandboxRequestBody;
  try {
    body = await readJsonBody<SandboxRequestBody>(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const action = body.action;
  if (!action) {
    return NextResponse.json({ error: "action is required." }, { status: 400 });
  }

  // Per-IP rate limit by action sensitivity
  const limit = action === "faucet" ? 3 : action === "placeOrder" || action === "verifyOrder" ? 15 : 30;
  const windowMs = action === "faucet" ? 60 * 60 * 1000 : 60 * 1000;
  if (!rateLimit(`${ip}:${action}`, limit, windowMs)) {
    return NextResponse.json(
      {
        code: "RATE_LIMITED",
        error: "Too many sandbox requests. Please wait before trying again.",
      },
      { status: 429 }
    );
  }

  let sid = readSession(request);
  let setCookieHeader: string | null = null;

  try {
    switch (action) {
      case "parseQr": {
        if (!isQrPayload(body.qrCode)) {
          return NextResponse.json({ error: "A valid EMVCo QR payload is required." }, { status: 400 });
        }
        if (!sid) {
          const created = newSession();
          sid = created.sid;
          setCookieHeader = created.cookie;
        }
        const parsed = await gaianSandbox.parseQr(body.qrCode, "TH");
        return attachCookie(NextResponse.json({ parsed }), setCookieHeader);
      }

      case "quote": {
        if (!isQrPayload(body.qrCode)) {
          return NextResponse.json({ error: "A valid EMVCo QR payload is required." }, { status: 400 });
        }
        const parsedQr = parseThaiPromptPayQr(body.qrCode);
        if (!parsedQr.validCrc || !parsedQr.isThailandThb) {
          return NextResponse.json(
            { error: parsedQr.errors.join(" ") || "Invalid Thai PromptPay QR." },
            { status: 400 }
          );
        }
        const amountThb = parsedQr.amountThb ?? Number(body.amountThb);
        if (!Number.isFinite(amountThb) || amountThb < 30 || amountThb > 10_000) {
          return NextResponse.json(
            { error: "Sandbox THB amount must be between 30 and 10,000 THB." },
            { status: 400 }
          );
        }
        const chainId = body.chainId ?? 101;
        if (!ALLOWED_CHAIN_IDS.has(chainId)) {
          return NextResponse.json({ error: "Unsupported sandbox chainId." }, { status: 400 });
        }
        const tokenSymbol = body.tokenSymbol ?? "USDC";
        if (tokenSymbol !== "USDC") {
          return NextResponse.json(
            { error: "Only USDC is enabled in Gaian Sandbox mode." },
            { status: 400 }
          );
        }
        let fromAddress: string | undefined;
        if (body.fromAddress) {
          const valid = chainId === 101 ? isSolanaAddress(body.fromAddress) : isEvmAddress(body.fromAddress);
          if (!valid) {
            return NextResponse.json(
              { error: "Invalid sender wallet address for the selected network." },
              { status: 400 }
            );
          }
          fromAddress = body.fromAddress;
        }

        if (!sid) {
          const created = newSession();
          sid = created.sid;
          setCookieHeader = created.cookie;
        }

        const quote = await gaianSandbox.createQuote({
          parsedQr,
          amountThb,
          chainId,
          tokenSymbol,
          fromAddress,
        });
        return attachCookie(
          NextResponse.json({
            quote,
            quoteToken: quoteToken(sid, quote.quoteId),
          }),
          setCookieHeader
        );
      }

      case "placeOrder": {
        if (!isUuid(body.quoteId)) {
          return NextResponse.json({ error: "A valid quoteId is required." }, { status: 400 });
        }
        if (!sid || !verifyToken(quoteToken(sid, body.quoteId), body.quoteToken)) {
          return NextResponse.json(
            {
              code: "ORDER_OWNERSHIP_DENIED",
              error: "This quote does not belong to your current sandbox session.",
            },
            { status: 403 }
          );
        }
        const order = await gaianSandbox.placeOrder(body.quoteId);
        if (!order?.orderId) {
          throw new Error("Gaian sandbox did not return a valid order.");
        }
        return NextResponse.json({
          order,
          orderToken: orderToken(sid, order.orderId),
        });
      }

      case "verifyOrder": {
        if (!isUuid(body.orderId)) {
          return NextResponse.json({ error: "A valid orderId is required." }, { status: 400 });
        }
        if (!sid || !verifyToken(orderToken(sid, body.orderId), body.orderToken)) {
          return NextResponse.json(
            {
              code: "ORDER_OWNERSHIP_DENIED",
              error: "This order does not belong to your current sandbox session.",
            },
            { status: 403 }
          );
        }
        const txHash = typeof body.transactionHash === "string" ? body.transactionHash.trim() : "";
        if (!isSolanaSignature(txHash) && !isEvmTxHash(txHash)) {
          return NextResponse.json(
            { error: "Invalid testnet transaction signature or hash format." },
            { status: 400 }
          );
        }
        const verification = await gaianSandbox.verifyOrder(body.orderId, txHash);
        return NextResponse.json({ verification });
      }

      case "getOrderStatus": {
        if (!isUuid(body.orderId)) {
          return NextResponse.json({ error: "A valid orderId is required." }, { status: 400 });
        }
        if (!sid || !verifyToken(orderToken(sid, body.orderId), body.orderToken)) {
          return NextResponse.json(
            {
              code: "ORDER_OWNERSHIP_DENIED",
              error: "This order does not belong to your current sandbox session.",
            },
            { status: 403 }
          );
        }
        const status = await gaianSandbox.getOrderStatus(body.orderId);
        return NextResponse.json({ status });
      }

      case "prepareGasless": {
        if (!isUuid(body.orderId)) {
          return NextResponse.json({ error: "A valid orderId is required." }, { status: 400 });
        }
        if (!sid || !verifyToken(orderToken(sid, body.orderId), body.orderToken)) {
          return NextResponse.json(
            {
              code: "ORDER_OWNERSHIP_DENIED",
              error: "This order does not belong to your current sandbox session.",
            },
            { status: 403 }
          );
        }
        if (!isSolanaAddress(body.userAddress)) {
          return NextResponse.json(
            { error: "A valid Solana Devnet user wallet address is required." },
            { status: 400 }
          );
        }
        // Fetch authoritative order terms directly from Gaian (never trust client-supplied deposit/amount).
        const order = await gaianSandbox.getOrderStatus(body.orderId);
        if (!order?.depositAddress || !order.settlementAmount) {
          return NextResponse.json(
            { error: "Could not load authoritative Gaian order terms." },
            { status: 400 }
          );
        }
        if (order.chainId !== 101) {
          return NextResponse.json(
            { error: "Managed Kora sponsorship is currently enabled for Solana Devnet (101)." },
            { status: 400 }
          );
        }
        const amountBaseUnits = Math.round(Number.parseFloat(order.settlementAmount) * 1e6).toString();
        const prepared = await koraSponsor.prepareSponsoredTransfer({
          chainId: 101,
          userAddress: body.userAddress,
          depositAddress: order.depositAddress,
          tokenMintOrAddress: SOLANA_DEVNET_USDC_MINT,
          amountBaseUnits,
        });
        return NextResponse.json({ sponsoredTx: prepared });
      }

      case "submitGasless": {
        if (!isUuid(body.orderId)) {
          return NextResponse.json({ error: "A valid orderId is required." }, { status: 400 });
        }
        if (!sid || !verifyToken(orderToken(sid, body.orderId), body.orderToken)) {
          return NextResponse.json(
            {
              code: "ORDER_OWNERSHIP_DENIED",
              error: "This order does not belong to your current sandbox session.",
            },
            { status: 403 }
          );
        }
        const partial =
          typeof body.partiallySignedTransaction === "string"
            ? body.partiallySignedTransaction.trim()
            : "";
        if (!partial || partial.length > 4096 || !/^[A-Za-z0-9+/=]+$/.test(partial)) {
          return NextResponse.json(
            { error: "A valid base64 partially-signed Solana transaction is required." },
            { status: 400 }
          );
        }
        const submission = await koraSponsor.submitPartiallySigned(partial);
        return NextResponse.json({ submission });
      }

      case "faucet": {
        if (!process.env.CDP_API_KEY_ID || !process.env.CDP_API_KEY_SECRET) {
          return NextResponse.json(
            { error: "Testnet faucet is not configured on this server." },
            { status: 503 }
          );
        }
        if (!isSolanaAddress(body.walletAddress)) {
          return NextResponse.json(
            { error: "A valid Solana Devnet wallet address is required." },
            { status: 400 }
          );
        }
        if (!sid) {
          const created = newSession();
          sid = created.sid;
          setCookieHeader = created.cookie;
        }
        if (!rateLimit(`sid:${sid}:faucet`, 2, 60 * 60 * 1000)) {
          return NextResponse.json(
            {
              code: "RATE_LIMITED",
              error: "Session Devnet faucet limit reached (2 drips/hour).",
            },
            { status: 429 }
          );
        }

        const { CdpClient } = await import("@coinbase/cdp-sdk");
        const cdp = new CdpClient();
        // Strictly Solana Devnet only (free testnet tokens, zero real value).
        const mode = body.faucetMode ?? "usdc_only";
        let solSig: string | null = null;
        if (mode === "sol_and_usdc") {
          const sol = await cdp.solana.requestFaucet({
            address: body.walletAddress,
            token: "sol",
          });
          solSig = sol.signature;
        }
        const usdc1 = await cdp.solana.requestFaucet({
          address: body.walletAddress,
          token: "usdc",
        });
        await new Promise((r) => setTimeout(r, 1200));
        const usdc2 = await cdp.solana.requestFaucet({
          address: body.walletAddress,
          token: "usdc",
        });
        return attachCookie(
          NextResponse.json({
            network: "solana:devnet",
            walletAddress: body.walletAddress,
            faucetMode: mode,
            solTx: solSig,
            usdcTxs: [usdc1.signature, usdc2.signature],
          }),
          setCookieHeader
        );
      }

      default:
        return NextResponse.json(
          {
            error:
              "Unsupported action. Use parseQr, quote, placeOrder, verifyOrder, getOrderStatus, prepareGasless, submitGasless, or faucet.",
          },
          { status: 400 }
        );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gaian sandbox request failed";
    const status = /CONFLICT|already submitted/i.test(message) ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
