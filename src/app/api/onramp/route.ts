import crypto from "crypto";
import { NextResponse } from "next/server";
import { CoinbaseOnRampAdapter } from "@/lib/onramp/coinbase-onramp";
import { MercuryoOnRampAdapter } from "@/lib/onramp/mercuryo";
import { RampNetworkOnRampAdapter } from "@/lib/onramp/ramp-network";
import type {
  OnRampAdapter,
  OnRampChain,
  OnRampCountry,
  OnRampFiatCurrency,
  OnRampPaymentMethod,
} from "@/lib/onramp/types";
import {
  GuardError,
  assertProductionDisabled,
  checkSameOrigin,
  clientIp,
  isEvmAddress,
  isSolanaAddress,
  rateLimit,
  readJsonBody,
  readSession,
} from "@/lib/sandbox-guard";

const ADAPTERS: OnRampAdapter[] = [
  new CoinbaseOnRampAdapter(),
  new RampNetworkOnRampAdapter(),
  new MercuryoOnRampAdapter(),
];

const VALID_CURRENCIES = new Set<OnRampFiatCurrency>(["USD", "THB"]);
const VALID_CHAINS = new Set<OnRampChain>(["solana", "base"]);
const VALID_METHODS = new Set<OnRampPaymentMethod>([
  "CARD",
  "APPLE_PAY",
  "GOOGLE_PAY",
  "BANK_TRANSFER",
]);
const VALID_COUNTRIES = new Set<OnRampCountry>(["US", "GB", "SG", "TH"]);

interface OnRampRequestBody {
  action?: "quotes" | "checkout" | "hostedCheckout";
  providerId?: string;
  fiatCurrency?: OnRampFiatCurrency;
  fiatAmount?: number;
  chain?: OnRampChain;
  paymentMethod?: OnRampPaymentMethod;
  country?: OnRampCountry;
  destinationAddress?: string;
  redirectUrl?: string;
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
  }

  const ip = clientIp(request);
  if (!rateLimit(`${ip}:onramp`, 30, 60_000)) {
    return NextResponse.json(
      { error: "Too many on-ramp quote requests. Please wait a moment." },
      { status: 429 }
    );
  }

  let body: OnRampRequestBody;
  try {
    body = await readJsonBody<OnRampRequestBody>(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const fiatCurrency = body.fiatCurrency ?? "USD";
  const chain = body.chain ?? "solana";
  const paymentMethod = body.paymentMethod ?? "CARD";
  const country = body.country ?? "US";
  const fiatAmount = Number(body.fiatAmount ?? 50);

  if (!VALID_CURRENCIES.has(fiatCurrency)) {
    return NextResponse.json({ error: "fiatCurrency must be USD or THB." }, { status: 400 });
  }
  if (!VALID_CHAINS.has(chain)) {
    return NextResponse.json({ error: "chain must be solana or base." }, { status: 400 });
  }
  if (!VALID_METHODS.has(paymentMethod)) {
    return NextResponse.json({ error: "Unsupported paymentMethod." }, { status: 400 });
  }
  if (!VALID_COUNTRIES.has(country)) {
    return NextResponse.json({ error: "Unsupported country." }, { status: 400 });
  }
  const maxAmt = fiatCurrency === "THB" ? 50_000 : 1_000;
  if (!Number.isFinite(fiatAmount) || fiatAmount < 2 || fiatAmount > maxAmt) {
    return NextResponse.json(
      { error: `fiatAmount must be between 2 and ${maxAmt} ${fiatCurrency}.` },
      { status: 400 }
    );
  }

  if (body.action === "hostedCheckout") {
    if (process.env.ONRAMP_HOSTED_PROD_ENABLED !== "true") {
      return NextResponse.json(
        {
          error: "Coinbase Hosted Onramp real-money checkout awaits explicit activation (ONRAMP_HOSTED_PROD_ENABLED=true).",
          hostedProdEnabled: false,
        },
        { status: 503 }
      );
    }
    const sid = readSession(request);
    if (!sid) {
      return NextResponse.json({ error: "Authenticated session required." }, { status: 401 });
    }
    const addr = (body.destinationAddress ?? "").trim();
    const validAddr = chain === "solana" ? isSolanaAddress(addr) : isEvmAddress(addr);
    if (!validAddr) {
      return NextResponse.json(
        { error: `Valid non-custodial ${chain} address is required.` },
        { status: 400 }
      );
    }
    const cbAdapter = new CoinbaseOnRampAdapter();
    const partnerUserRef = `bf_topup_${crypto.randomBytes(8).toString("hex")}`;
    const session = await cbAdapter.createHostedProdCheckout({
      fiatCurrency,
      fiatAmount,
      chain,
      paymentMethod,
      country,
      destinationAddress: addr,
      partnerUserRef,
      redirectUrl: body.redirectUrl,
    });
    return NextResponse.json({ hostedProdEnabled: true, session });
  }

  if (body.action === "checkout") {
    try {
      assertProductionDisabled();
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Live card checkout awaits provider KYB activation." },
        { status: 503 }
      );
    }
    const adapter = ADAPTERS.find((a) => a.id === body.providerId);
    if (!adapter) {
      return NextResponse.json({ error: "Unknown on-ramp providerId." }, { status: 400 });
    }
    const addr = (body.destinationAddress ?? "").trim();
    const validAddr = chain === "solana" ? isSolanaAddress(addr) : isEvmAddress(addr);
    if (!validAddr) {
      return NextResponse.json(
        {
          error: `Please provide a valid non-custodial ${chain === "solana" ? "Solana" : "Base (0x...)"} wallet address.`,
        },
        { status: 400 }
      );
    }
    try {
      const session = await adapter.createSandboxCheckout({
        fiatCurrency,
        fiatAmount,
        chain,
        paymentMethod,
        country,
        destinationAddress: addr,
      });
      return NextResponse.json({
        productionPurchasesEnabled: false,
        session,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to prepare sandbox checkout." },
        { status: 400 }
      );
    }
  }

  // Default: fetch live quotes across all registered OnRampAdapters in parallel
  const quotes = await Promise.all(
    ADAPTERS.map(async (adapter) => {
      try {
        return await adapter.getQuote({
          fiatCurrency,
          fiatAmount,
          chain,
          paymentMethod,
          country,
        });
      } catch (err) {
        return {
          providerId: adapter.id,
          displayName: adapter.displayName,
          available: false,
          unavailableReason:
            err instanceof Error ? err.message : "Quote request failed.",
          quoteSource: "LIVE_API_QUOTE" as const,
          fiatCurrency,
          fiatAmount,
          chain,
          paymentMethod,
          country,
          usdcReceived: null,
          providerFeeFiat: null,
          networkFeeFiat: null,
          effectiveFeePercent: null,
          minPurchaseLabel: "—",
          thailandSupported: adapter.id !== "coinbase-onramp",
          deliversToNonCustodialWallet: true,
          chargebackMoR: adapter.displayName,
          sandboxCheckoutSupported: false,
          caveats: [],
        };
      }
    })
  );

  return NextResponse.json({
    productionPurchasesEnabled: process.env.ONRAMP_HOSTED_PROD_ENABLED === "true",
    hostedProdEnabled: process.env.ONRAMP_HOSTED_PROD_ENABLED === "true",
    quotes,
  });
}
