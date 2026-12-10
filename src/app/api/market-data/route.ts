import { NextResponse } from "next/server";
import {
  getAssetHistoricalChart,
  getAssetMarketDetails,
  getCoinGeckoKeyUsage,
  getCoinGeckoSessionMetrics,
  valuatePortfolioAssets,
  type AssetValuationInput,
  type ChartRange,
  type MarketChain,
} from "@/lib/market-data/coingecko";
import { GuardError, checkSameOrigin, clientIp, rateLimit, readJsonBody, readSession } from "@/lib/sandbox-guard";

export const runtime = "nodejs";

const VALID_CHAINS = new Set<MarketChain>([
  "solana",
  "base",
  "ethereum",
  "bsc",
  "arbitrum",
  "polygon",
]);
const VALID_RANGES = new Set<ChartRange>(["24H", "7D", "30D", "1Y"]);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  if (searchParams.get("checkKey") === "1") {
    const ip = clientIp(request);
    if (!rateLimit(`${ip}:market-data-key`, 6, 60_000)) {
      return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
    }
    const sid = readSession(request);
    const hasAdminToken =
      Boolean(process.env.ADMIN_DIAGNOSTIC_TOKEN) &&
      request.headers.get("x-admin-token") === process.env.ADMIN_DIAGNOSTIC_TOKEN;
    if (!sid && !hasAdminToken && process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Authenticated session required for key usage check." }, { status: 401 });
    }
    const usage = await getCoinGeckoKeyUsage();
    return NextResponse.json(usage);
  }
  return NextResponse.json(getCoinGeckoSessionMetrics());
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
  }

  const ip = clientIp(request);
  if (!rateLimit(`${ip}:market-data`, 60, 60_000)) {
    return NextResponse.json(
      { error: "Too many market data requests. Please wait a moment." },
      { status: 429 }
    );
  }

  let body: {
    action?: "valuate" | "chart" | "details";
    assets?: AssetValuationInput[];
    chain?: MarketChain;
    addressOrMint?: string;
    range?: ChartRange;
  };

  try {
    body = await readJsonBody(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.action === "chart") {
    if (!rateLimit(`${ip}:market-data-chart`, 20, 60_000)) {
      return NextResponse.json(
        { error: "Too many chart requests. Please wait a moment." },
        { status: 429 }
      );
    }
    const chain = body.chain ?? "solana";
    const addressOrMint = (body.addressOrMint ?? "").trim();
    const range = body.range ?? "7D";
    if (!VALID_CHAINS.has(chain) || !addressOrMint || !VALID_RANGES.has(range)) {
      return NextResponse.json(
        { error: "Valid chain, addressOrMint, and range (24H|7D|30D|1Y) are required." },
        { status: 400 }
      );
    }
    const chart = await getAssetHistoricalChart({ chain, addressOrMint, range });
    return NextResponse.json(chart);
  }

  if (body.action === "details") {
    if (!rateLimit(`${ip}:market-data-details`, 30, 60_000)) {
      return NextResponse.json(
        { error: "Too many asset detail requests. Please wait a moment." },
        { status: 429 }
      );
    }
    const chain = body.chain ?? "solana";
    const addressOrMint = (body.addressOrMint ?? "").trim();
    if (!VALID_CHAINS.has(chain) || !addressOrMint) {
      return NextResponse.json(
        { error: "Valid chain and addressOrMint are required." },
        { status: 400 }
      );
    }
    const details = await getAssetMarketDetails({ chain, addressOrMint });
    return NextResponse.json(details);
  }

  if (body.action === "valuate") {
    const rawAssets = Array.isArray(body.assets) ? body.assets.slice(0, 40) : [];
    const sanitized: AssetValuationInput[] = rawAssets.filter(
      (a) =>
        a &&
        VALID_CHAINS.has(a.chain) &&
        typeof a.addressOrMint === "string" &&
        a.addressOrMint.trim().length > 0 &&
        typeof a.balanceUi === "number" &&
        Number.isFinite(a.balanceUi) &&
        a.balanceUi >= 0
    );
    const valuation = await valuatePortfolioAssets(sanitized);
    return NextResponse.json(valuation);
  }

  return NextResponse.json({ error: "Unsupported market-data action." }, { status: 400 });
}
