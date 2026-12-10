import crypto from "crypto";
import { NextResponse } from "next/server";
import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import { getBahtFlowStore } from "@/lib/db/store";
import {
  assertNoConcurrentInFlightOrder,
  assertPublicProductionAuthorized,
  getProductionLimits,
} from "@/lib/providers/gaian-production";
import { checkSameOrigin, quoteToken, readSession, verifyToken } from "@/lib/sandbox-guard";
import {
  DEFAULT_QUOTE_TTL_MS,
  DFLOW_TOKENS,
  MAX_ALLOWED_PRICE_IMPACT_PCT,
  atomicToUi,
  uiToAtomic,
  type DFlowQuote,
  type DiscoveredSolanaAsset,
} from "@/lib/dflow/swap-engine";

export const runtime = "nodejs";

export async function GET() {
  const { url, apiKey, tier } = getDFlowBaseUrl();
  return NextResponse.json({
    configured: Boolean(apiKey),
    apiTier: tier,
    endpoint: url,
  });
}

const MAINNET_RPC_URL =
  process.env.SOLANA_MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";

function getDFlowBaseUrl(): { url: string; apiKey: string | null; tier: "production-key" | "dev-public" } {
  const apiKey = process.env.DFLOW_API_KEY?.trim() || null;
  const customUrl = process.env.DFLOW_TRADE_API_URL?.trim();
  if (customUrl) {
    return { url: customUrl.replace(/\/$/, ""), apiKey, tier: apiKey ? "production-key" : "dev-public" };
  }
  return apiKey
    ? { url: "https://quote-api.dflow.net", apiKey, tier: "production-key" }
    : { url: "https://dev-quote-api.dflow.net", apiKey: null, tier: "dev-public" };
}

interface RawDFlowOrderResponse {
  inAmount?: string;
  outAmount?: string;
  minOutAmount?: string;
  otherAmountThreshold?: string;
  slippageBps?: number;
  priceImpactPct?: string | number;
  routePlan?: Array<{ venue?: string; marketKey?: string }>;
  transaction?: string;
  lastValidBlockHeight?: number;
  executionMode?: string;
  transactionVersion?: string;
  msg?: string;
  error?: string;
}

const KNOWN_MINT_META: Record<string, { symbol: string; name: string; decimals: number }> = {
  [DFLOW_TOKENS.SOL.mint]: { symbol: "SOL", name: "Solana", decimals: 9 },
  [DFLOW_TOKENS.USDC.mint]: { symbol: "USDC", name: "USD Coin", decimals: 6 },
  [DFLOW_TOKENS.USDT.mint]: { symbol: "USDT", name: "Tether USD", decimals: 6 },
  [DFLOW_TOKENS.JUP.mint]: { symbol: "JUP", name: "Jupiter", decimals: 6 },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: "BONK", name: "Bonk", decimals: 5 },
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": { symbol: "PYUSD", name: "PayPal USD", decimals: 6 },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: { symbol: "WIF", name: "dogwifhat", decimals: 6 },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: "JitoSOL", name: "Jito Staked SOL", decimals: 9 },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: "mSOL", name: "Marinade Staked SOL", decimals: 9 },
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R": { symbol: "RAY", name: "Raydium", decimals: 6 },
};

function resolveTokenDescriptor(params: {
  inputSymbol?: string;
  inputMint?: string;
  decimals?: number;
}): { symbol: string; name: string; mint: string; decimals: number } {
  if (params.inputMint) {
    const known = KNOWN_MINT_META[params.inputMint];
    return {
      symbol: params.inputSymbol || known?.symbol || `${params.inputMint.slice(0, 4)}…${params.inputMint.slice(-4)}`,
      name: known?.name || params.inputSymbol || "Solana Token",
      mint: params.inputMint,
      decimals: typeof params.decimals === "number" ? params.decimals : known?.decimals ?? 6,
    };
  }
  const sym = (params.inputSymbol || "SOL").toUpperCase();
  if (sym in DFLOW_TOKENS) {
    const t = DFLOW_TOKENS[sym as keyof typeof DFLOW_TOKENS];
    return { symbol: t.symbol, name: t.name, mint: t.mint, decimals: t.decimals };
  }
  const match = Object.entries(KNOWN_MINT_META).find(([, m]) => m.symbol.toUpperCase() === sym);
  if (match) {
    return { symbol: match[1].symbol, name: match[1].name, mint: match[0], decimals: match[1].decimals };
  }
  throw new Error(`Token mint address is required for ${params.inputSymbol ?? "custom token"}.`);
}

async function fetchRawDFlowOrder(params: {
  inputMint: string;
  amountAtomic: string;
  userPublicKey?: string;
  slippageBps: number;
}): Promise<{ raw: RawDFlowOrderResponse; tier: "production-key" | "dev-public" }> {
  const usdc = DFLOW_TOKENS.USDC;
  const { url, apiKey, tier } = getDFlowBaseUrl();

  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: usdc.mint,
    amount: params.amountAtomic,
    slippageBps: String(params.slippageBps),
  });
  if (params.userPublicKey) {
    qs.set("userPublicKey", params.userPublicKey);
    qs.set("transactionVersion", "v0");
  }

  const headers: HeadersInit = { Accept: "application/json" };
  if (apiKey) headers["x-api-key"] = apiKey;

  const res = await fetch(`${url}/order?${qs.toString()}`, {
    headers,
    cache: "no-store",
  });
  const raw = (await res.json()) as RawDFlowOrderResponse;
  if (!res.ok || !raw.outAmount) {
    throw new Error(raw.msg || raw.error || `DFlow API returned HTTP ${res.status}`);
  }
  return { raw, tier };
}

function normalizeDFlowOrder(
  token: { symbol: string; mint: string; decimals: number },
  raw: RawDFlowOrderResponse,
  tier: "production-key" | "dev-public"
): DFlowQuote {
  const usdc = DFLOW_TOKENS.USDC;
  const inAtomic = raw.inAmount || "0";
  const outAtomic = raw.outAmount || "0";
  const minOutAtomic = raw.minOutAmount || raw.otherAmountThreshold || outAtomic;

  const venues = Array.from(
    new Set((raw.routePlan ?? []).map((r) => r.venue).filter((v): v is string => Boolean(v)))
  );

  return {
    inputSymbol: token.symbol,
    inputMint: token.mint,
    inputAmountAtomic: inAtomic,
    inputAmountUi: atomicToUi(inAtomic, token.decimals),
    outputSymbol: "USDC",
    outputMint: usdc.mint,
    outAmountAtomic: outAtomic,
    estimatedUsdc: atomicToUi(outAtomic, usdc.decimals),
    minOutAmountAtomic: minOutAtomic,
    minExpectedUsdc: atomicToUi(minOutAtomic, usdc.decimals),
    slippageBps: typeof raw.slippageBps === "number" ? raw.slippageBps : 50,
    priceImpactPct: Number(raw.priceImpactPct ?? 0) || 0,
    estimatedNetworkFeeSol: 0.000005,
    routeSummary: venues.length > 0 ? venues.join(" → ") : "DFlow Aggregator",
    transactionVersion: raw.transactionVersion || "v0",
    lastValidBlockHeight: typeof raw.lastValidBlockHeight === "number" ? raw.lastValidBlockHeight : null,
    unsignedTransactionBase64: raw.transaction || null,
    apiTier: tier,
    environment: "mainnet-readonly",
    quotedAtMs: Date.now(),
  };
}

async function rpcPost(method: string, params: unknown[]) {
  const res = await fetch(MAINNET_RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  return res.json() as Promise<{ result?: unknown; error?: { message?: string } }>;
}

interface ParsedTokenAccountEntry {
  account?: {
    data?: {
      parsed?: {
        info?: {
          mint?: string;
          state?: string;
          tokenAmount?: { uiAmount?: number; decimals?: number; amount?: string };
        };
      };
    };
  };
}

async function fetchMainnetBalancesServer(walletAddress: string) {
  const [solRes, splRes, tok22Res] = await Promise.all([
    rpcPost("getBalance", [walletAddress]),
    rpcPost("getTokenAccountsByOwner", [
      walletAddress,
      { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
      { encoding: "jsonParsed" },
    ]),
    rpcPost("getTokenAccountsByOwner", [
      walletAddress,
      { programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" },
      { encoding: "jsonParsed" },
    ]),
  ]);

  const lamports = Number((solRes.result as { value?: number } | undefined)?.value ?? 0);
  const solUi = lamports / 1e9;
  let usdc = 0;
  let usdt = 0;
  let jup = 0;

  const byMint = new Map<
    string,
    { balanceUi: number; decimals: number; isFrozen: boolean; tokenStandard: "spl" | "token-2022" }
  >();
  const splAccounts = (splRes.result as { value?: ParsedTokenAccountEntry[] } | undefined)?.value ?? [];
  const tok22Accounts = (tok22Res.result as { value?: ParsedTokenAccountEntry[] } | undefined)?.value ?? [];

  for (const [std, accounts] of [
    ["spl", splAccounts] as const,
    ["token-2022", tok22Accounts] as const,
  ]) {
    for (const acc of accounts) {
      const info = acc.account?.data?.parsed?.info;
      const mint = info?.mint;
      if (!mint) continue;
      const amt = Number(info?.tokenAmount?.uiAmount ?? 0);
      const decimals = Number(info?.tokenAmount?.decimals ?? 6);
      const isFrozen = info?.state === "frozen";

      if (mint === DFLOW_TOKENS.USDC.mint) usdc += amt;
      else if (mint === DFLOW_TOKENS.USDT.mint) usdt += amt;
      else if (mint === DFLOW_TOKENS.JUP.mint) jup += amt;

      if (amt <= 0) continue;
      const prev = byMint.get(mint);
      byMint.set(mint, {
        balanceUi: (prev?.balanceUi ?? 0) + amt,
        decimals: prev?.decimals ?? decimals,
        isFrozen: Boolean(prev?.isFrozen || isFrozen),
        tokenStandard: prev?.tokenStandard ?? std,
      });
    }
  }

  const discoveredRaw: DiscoveredSolanaAsset[] = [];
  if (solUi > 0) {
    discoveredRaw.push({
      mint: DFLOW_TOKENS.SOL.mint,
      symbol: "SOL",
      name: "Solana",
      decimals: 9,
      balanceUi: solUi,
      isNativeSol: true,
      tokenStandard: "native",
      isFrozen: false,
      eligible: false,
    });
  }

  for (const [mint, entry] of byMint.entries()) {
    if (mint === DFLOW_TOKENS.USDC.mint) continue;
    const meta = KNOWN_MINT_META[mint];
    discoveredRaw.push({
      mint,
      symbol: meta?.symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`,
      name: meta?.name ?? "Solana Token",
      decimals: meta?.decimals ?? entry.decimals,
      balanceUi: entry.balanceUi,
      isNativeSol: false,
      tokenStandard: entry.tokenStandard,
      isFrozen: entry.isFrozen,
      eligible: false,
    });
  }

  // Probe DFlow route & liquidity for up to 24 non-frozen discovered tokens
  const assets = await Promise.all(
    discoveredRaw.slice(0, 24).map(async (asset): Promise<DiscoveredSolanaAsset> => {
      if (asset.isFrozen) {
        return { ...asset, eligible: false, ineligibleReason: "Frozen token account" };
      }
      // Leave tiny SOL reserve for rent/fees if native SOL
      const probeUi = asset.isNativeSol
        ? Math.max(0, asset.balanceUi - 0.005)
        : asset.balanceUi;
      if (probeUi <= 0) {
        return { ...asset, eligible: false, ineligibleReason: "Balance too small" };
      }
      try {
        const probeAtomic = uiToAtomic(probeUi, asset.decimals);
        const { raw, tier } = await fetchRawDFlowOrder({
          inputMint: asset.mint,
          amountAtomic: probeAtomic,
          slippageBps: 50,
        });
        const quote = normalizeDFlowOrder(asset, raw, tier);
        if (quote.priceImpactPct > MAX_ALLOWED_PRICE_IMPACT_PCT) {
          return {
            ...asset,
            eligible: false,
            priceImpactPct: quote.priceImpactPct,
            estimatedUsdcValue: quote.estimatedUsdc,
            ineligibleReason: `Low liquidity (${quote.priceImpactPct.toFixed(1)}% impact)`,
          };
        }
        return {
          ...asset,
          eligible: quote.estimatedUsdc > 0,
          estimatedUsdcValue: quote.estimatedUsdc,
          priceImpactPct: quote.priceImpactPct,
          routeSummary: quote.routeSummary,
        };
      } catch {
        return {
          ...asset,
          eligible: false,
          ineligibleReason: "No executable DFlow route",
        };
      }
    })
  );

  return {
    walletAddress,
    sol: solUi,
    usdc,
    usdt,
    jup,
    assets,
  };
}

function extractTxMessageHash(txBase64: string): {
  messageHash: string;
  feePayer: string | null;
} {
  const raw = Buffer.from(txBase64, "base64");
  try {
    const vtx = VersionedTransaction.deserialize(raw);
    const msgBytes = vtx.message.serialize();
    return {
      messageHash: crypto.createHash("sha256").update(msgBytes).digest("hex").slice(0, 24),
      feePayer: vtx.message.staticAccountKeys[0]?.toBase58() ?? null,
    };
  } catch {
    const ltx = Transaction.from(raw);
    const msgBytes = ltx.serializeMessage();
    return {
      messageHash: crypto.createHash("sha256").update(msgBytes).digest("hex").slice(0, 24),
      feePayer: ltx.feePayer?.toBase58() ?? null,
    };
  }
}

const usedSwapTokens = new Set<string>();

function attachSwapToken(sid: string | null, q: DFlowQuote): DFlowQuote {
  if (!sid || !q.unsignedTransactionBase64) return q;
  try {
    const { messageHash } = extractTxMessageHash(q.unsignedTransactionBase64);
    const swapTokenExpiresAtMs = Date.now() + DEFAULT_QUOTE_TTL_MS;
    const bound = `dflow:${q.inputMint}:${q.inputAmountAtomic}:${q.minOutAmountAtomic}:${messageHash}:${swapTokenExpiresAtMs}`;
    return { ...q, swapToken: quoteToken(sid, bound), swapTokenExpiresAtMs };
  } catch {
    return q;
  }
}

export async function POST(request: Request) {
  try {
    const sid = readSession(request);
    const body = (await request.json()) as {
      action?: "quote" | "shortfallQuote" | "balances" | "simulate" | "broadcast";
      signedTransactionBase64?: string;
      swapToken?: string;
      inputSymbol?: string;
      inputMint?: string;
      decimals?: number;
      inputAmountUi?: number;
      shortfallUsdc?: number;
      userPublicKey?: string;
      slippageBps?: number;
      walletAddress?: string;
      quote?: DFlowQuote;
    };

    if (body.action === "balances") {
      if (!body.walletAddress) {
        return NextResponse.json({ error: "walletAddress required" }, { status: 400 });
      }
      const balances = await fetchMainnetBalancesServer(body.walletAddress);
      return NextResponse.json({ balances });
    }

    if (body.action === "quote") {
      const token = resolveTokenDescriptor({
        inputSymbol: body.inputSymbol,
        inputMint: body.inputMint,
        decimals: body.decimals,
      });
      const ui = Number(body.inputAmountUi ?? 0);
      if (!Number.isFinite(ui) || ui <= 0) {
        return NextResponse.json(
          { error: `Enter a positive ${token.symbol} amount.` },
          { status: 400 }
        );
      }
      const amountAtomic = uiToAtomic(ui, token.decimals);
      const { raw, tier } = await fetchRawDFlowOrder({
        inputMint: token.mint,
        amountAtomic,
        userPublicKey: body.userPublicKey,
        slippageBps: body.slippageBps ?? 50,
      });
      return NextResponse.json({ quote: attachSwapToken(sid, normalizeDFlowOrder(token, raw, tier)) });
    }

    if (body.action === "shortfallQuote") {
      const token = resolveTokenDescriptor({
        inputSymbol: body.inputSymbol,
        inputMint: body.inputMint,
        decimals: body.decimals,
      });
      const shortfallUsdc = Number(body.shortfallUsdc ?? 0);
      const slippageBps = body.slippageBps ?? 50;
      if (!Number.isFinite(shortfallUsdc) || shortfallUsdc <= 0) {
        return NextResponse.json({ error: "Invalid shortfallUsdc." }, { status: 400 });
      }

      // Probe 1 unit (or 0.1 SOL) to get accurate current USDC rate, then size ExactIn so minExpectedUsdc >= shortfallUsdc
      const probeUi = token.mint === DFLOW_TOKENS.SOL.mint ? 0.1 : 1;
      const probeAtomic = uiToAtomic(probeUi, token.decimals);
      const { raw: probeRaw } = await fetchRawDFlowOrder({
        inputMint: token.mint,
        amountAtomic: probeAtomic,
        slippageBps,
      });
      const probeUsdc = atomicToUi(probeRaw.outAmount || "0", DFLOW_TOKENS.USDC.decimals);
      if (probeUsdc <= 0) {
        throw new Error("Could not determine DFlow conversion rate.");
      }

      const unitPriceUsdc = probeUsdc / probeUi;
      const bufferMultiplier = 1 + slippageBps / 10_000 + 0.0035;
      let targetInputUi = (shortfallUsdc / unitPriceUsdc) * bufferMultiplier;

      let { raw, tier } = await fetchRawDFlowOrder({
        inputMint: token.mint,
        amountAtomic: uiToAtomic(targetInputUi, token.decimals),
        userPublicKey: body.userPublicKey,
        slippageBps,
      });
      let quote = normalizeDFlowOrder(token, raw, tier);

      if (quote.minExpectedUsdc < shortfallUsdc) {
        const ratio = (shortfallUsdc / Math.max(0.0001, quote.minExpectedUsdc)) * 1.004;
        targetInputUi = targetInputUi * ratio;
        const retry = await fetchRawDFlowOrder({
          inputMint: token.mint,
          amountAtomic: uiToAtomic(targetInputUi, token.decimals),
          userPublicKey: body.userPublicKey,
          slippageBps,
        });
        quote = normalizeDFlowOrder(token, retry.raw, retry.tier);
      }

      return NextResponse.json({ quote: attachSwapToken(sid, quote) });
    }

    if (body.action === "simulate") {
      const q = body.quote;
      if (!q || !body.walletAddress) {
        return NextResponse.json({ error: "quote and walletAddress required" }, { status: 400 });
      }
      const byteLength = q.unsignedTransactionBase64
        ? Buffer.from(q.unsignedTransactionBase64, "base64").length
        : 0;
      let validDeserializedTx = false;
      if (q.unsignedTransactionBase64) {
        const raw = Buffer.from(q.unsignedTransactionBase64, "base64");
        try {
          VersionedTransaction.deserialize(raw);
          validDeserializedTx = true;
        } catch {
          try {
            Transaction.from(raw);
            validDeserializedTx = true;
          } catch {
            validDeserializedTx = false;
          }
        }
      }

      // Safe local + read-only RPC simulation only — NO mainnet broadcast
      let rpcSimulation: {
        checked: boolean;
        err: unknown | null;
        unitsConsumed: number | null;
        errorMessage?: string;
      } = { checked: false, err: null, unitsConsumed: null };

      if (q.unsignedTransactionBase64 && validDeserializedTx) {
        try {
          const simRes = await fetch(MAINNET_RPC_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "simulateTransaction",
              params: [
                q.unsignedTransactionBase64,
                {
                  encoding: "base64",
                  sigVerify: false,
                  replaceRecentBlockhash: true,
                  commitment: "processed",
                },
              ],
            }),
            cache: "no-store",
          });
          if (simRes.ok) {
            const simJson = (await simRes.json()) as {
              result?: { value?: { err?: unknown; unitsConsumed?: number } };
              error?: { message?: string };
            };
            const val = simJson.result?.value;
            rpcSimulation = {
              checked: true,
              err: val?.err ?? (simJson.error ? simJson.error : null),
              unitsConsumed: typeof val?.unitsConsumed === "number" ? val.unitsConsumed : null,
              ...(simJson.error?.message ? { errorMessage: simJson.error.message } : {}),
            };
          }
        } catch (simErr) {
          rpcSimulation = {
            checked: false,
            err: null,
            unitsConsumed: null,
            errorMessage: simErr instanceof Error ? simErr.message : "RPC simulation unavailable",
          };
        }
      }

      return NextResponse.json({
        result: {
          status: "simulated",
          simulatedUsdcReceived: q.minExpectedUsdc,
          inputSymbol: q.inputSymbol,
          inputAmountUi: q.inputAmountUi,
          routeSummary: q.routeSummary,
          txInspection: {
            hasUnsignedTx: Boolean(q.unsignedTransactionBase64),
            validDeserializedTx,
            transactionVersion: q.transactionVersion,
            byteLength,
            lastValidBlockHeight: q.lastValidBlockHeight,
            rpcSimulation,
          },
        },
      });
    }

    if (body.action === "broadcast") {
      if (!checkSameOrigin(request)) {
        return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
      }
      const sid = readSession(request);
      if (!sid) {
        return NextResponse.json({ error: "Authenticated session required." }, { status: 401 });
      }
      const store = getBahtFlowStore();
      const user = await store.resolveOrCreateUserForSession(sid);
      const limits = getProductionLimits();
      try {
        assertPublicProductionAuthorized({ amountThb: limits.minThb, user });
        assertNoConcurrentInFlightOrder(await store.listOrders(user.id, "production"));
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Production swap not authorized." },
          { status: 403 }
        );
      }

      if (!body.signedTransactionBase64 || !body.quote || !body.swapToken) {
        return NextResponse.json(
          { error: "signedTransactionBase64, quote, and swapToken required." },
          { status: 400 }
        );
      }
      if (body.quote.estimatedUsdc > limits.maxSwapUsdc) {
        return NextResponse.json(
          { error: `Swap output exceeds configured per-swap cap ($${limits.maxSwapUsdc.toFixed(2)} USDC).` },
          { status: 403 }
        );
      }

      const expiresAt = Number(body.quote.swapTokenExpiresAtMs ?? 0);
      if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
        return NextResponse.json(
          { error: "Swap authorization expired. Refresh quote and try again." },
          { status: 403 }
        );
      }

      const { messageHash, feePayer } = extractTxMessageHash(body.signedTransactionBase64);
      const expectedBound = `dflow:${body.quote.inputMint}:${body.quote.inputAmountAtomic}:${body.quote.minOutAmountAtomic}:${messageHash}:${expiresAt}`;
      if (!verifyToken(quoteToken(sid, expectedBound), body.swapToken)) {
        return NextResponse.json(
          { error: "Swap transaction does not match the approved DFlow quote." },
          { status: 403 }
        );
      }
      const swapNonceHash = crypto.createHash("sha256").update(body.swapToken).digest("hex");
      const consumed = await store.consumeNonce(`dflow:${swapNonceHash}`, expiresAt);
      if (!consumed) {
        return NextResponse.json(
          { error: "Swap authorization already used (replay blocked)." },
          { status: 409 }
        );
      }

      if (!feePayer || feePayer !== user.walletAddress) {
        return NextResponse.json(
          { error: "Swap feePayer must match authenticated user wallet." },
          { status: 403 }
        );
      }

      const raw = Buffer.from(body.signedTransactionBase64, "base64");
      const conn = new Connection(MAINNET_RPC_URL, "confirmed");
      const signature = await conn.sendRawTransaction(raw, {
        skipPreflight: false,
        maxRetries: 3,
      });
      await conn.confirmTransaction(signature, "confirmed");
      return NextResponse.json({
        result: {
          status: "confirmed",
          signature,
        },
      });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "DFlow route error" },
      { status: 500 }
    );
  }
}
