import { NextResponse } from "next/server";
import {
  fetchEvmMultiChainBalances,
  quoteCrossChainToSolanaUsdc,
} from "@/lib/payments/crosschain-router";
import type { SupportedEvmChainKey } from "@/lib/wallet/evm-adapters";
import {
  GuardError,
  checkSameOrigin,
  clientIp,
  isEvmAddress,
  rateLimit,
  readJsonBody,
} from "@/lib/sandbox-guard";

export const runtime = "nodejs";

const VALID_EVM_CHAINS = new Set<SupportedEvmChainKey>([
  "base",
  "bsc",
  "ethereum",
  "arbitrum",
  "polygon",
]);

export async function GET() {
  return NextResponse.json({
    multichainExecutionEnabled: process.env.MULTICHAIN_PAYMENTS_ENABLED === "true",
    directGaianChains: [
      { chain: "solana", chainId: 101, currencies: ["USDC", "USDT"] },
      { chain: "base", chainId: 8453, currencies: ["USDC"] },
      { chain: "bsc", chainId: 56, currencies: ["USDT"] },
    ],
    bridgedToSolanaChains: ["ethereum", "arbitrum", "polygon"],
  });
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
  }

  const ip = clientIp(request);
  if (!rateLimit(`${ip}:multichain`, 40, 60_000)) {
    return NextResponse.json(
      { error: "Too many multi-chain requests. Please wait a moment." },
      { status: 429 }
    );
  }

  let body: {
    action?: "balances" | "quote";
    evmAddress?: string;
    sourceChain?: SupportedEvmChainKey;
    amountUsd?: number;
  };

  try {
    body = await readJsonBody(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.action === "balances") {
    const addr = (body.evmAddress ?? "").trim();
    if (!isEvmAddress(addr)) {
      return NextResponse.json({ error: "Valid EVM 0x address is required." }, { status: 400 });
    }
    const balances = await fetchEvmMultiChainBalances(addr);
    return NextResponse.json({ evmAddress: addr, balances });
  }

  if (body.action === "quote") {
    const chain = body.sourceChain ?? "base";
    const amountUsd = Number(body.amountUsd ?? 10);
    if (!VALID_EVM_CHAINS.has(chain) || !Number.isFinite(amountUsd) || amountUsd <= 0) {
      return NextResponse.json(
        { error: "Valid sourceChain and positive amountUsd are required." },
        { status: 400 }
      );
    }
    const quotes = await quoteCrossChainToSolanaUsdc({
      sourceChain: chain,
      amountUsd,
    });
    return NextResponse.json({ sourceChain: chain, amountUsd, quotes });
  }

  return NextResponse.json({ error: "Unsupported multichain action." }, { status: 400 });
}
