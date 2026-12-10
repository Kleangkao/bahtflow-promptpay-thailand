import { describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { getAssetHistoricalChart, valuatePortfolioAssets } from "@/lib/market-data/coingecko";
import { buildSmartFundingPlan } from "@/lib/payments/funding-planner";
import {
  SOLANA_MAINNET_USDC_MINT,
  SOLANA_MAINNET_USDT_MINT,
  deriveAssociatedTokenAddress,
  verifyDirectUsdcTransferTx,
  verifySponsoredUsdcTransferTx,
} from "@/lib/gas-sponsor/candide-kora";
import {
  decimalAmountToBaseUnits,
  encodeErc20TransferCalldata,
  isEvmDirectAuthorizedForUser,
  isEvmDirectExecutionEnabled,
  verifyEvmReceiptLogs,
} from "@/lib/payments/evm-direct";
import { getBahtFlowStore } from "@/lib/db/store";
import { DFLOW_TOKENS } from "@/lib/dflow/swap-engine";

describe("Workstream 02 — CoinGecko Analyst Market Data Service", () => {
  it("falls back gracefully without assigning $0 when COINGECKO_API_KEY is unset", async () => {
    const prev = process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_API_KEY;
    try {
      const res = await valuatePortfolioAssets([
        {
          chain: "solana",
          addressOrMint: DFLOW_TOKENS.USDC.mint,
          symbol: "USDC",
          name: "USD Coin",
          decimals: 6,
          balanceUi: 12.5,
          tokenStandard: "spl",
          spendableForPromptPay: true,
        },
        {
          chain: "solana",
          addressOrMint: "native",
          symbol: "SOL",
          name: "Solana",
          decimals: 9,
          balanceUi: 0.25,
          tokenStandard: "native",
          spendableForPromptPay: false,
        },
      ]);

      expect(res.available).toBe(false);
      expect(res.source).toBe("unavailable");
      expect(res.spendableUsd).toBe(12.5);
      expect(res.assets[1].usdPrice).toBeNull();
      expect(res.assets[1].priceStatus).toBe("unavailable");
      expect(res.attribution.text).toBe("Data provided by CoinGecko");
    } finally {
      if (prev !== undefined) process.env.COINGECKO_API_KEY = prev;
    }
  });
});

describe("Workstreams 04 & 05 — Smart Funding Planner", () => {
  it("selects direct Solana USDC when SOL gas and USDC balance are sufficient", () => {
    const plan = buildSmartFundingPlan({
      requiredSettlementAmount: 3.21,
      providerFeeUsd: 0.15,
      amountThb: 100,
      solanaWallet: {
        address: "45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF",
        solBalance: 0.05,
        usdcBalance: 10,
        usdtBalance: 0,
        assets: [],
      },
    });
    expect(plan.fundable).toBe(true);
    expect(plan.recommendedRoute?.kind).toBe("direct-solana-usdc");
    expect(plan.recommendedRoute?.signaturesRequired).toBe(1);
  });

  it("selects Kora 0-SOL Gasless when wallet has 0 SOL and sufficient USDC", () => {
    const plan = buildSmartFundingPlan({
      requiredSettlementAmount: 3.21,
      providerFeeUsd: 0.15,
      amountThb: 100,
      solanaWallet: {
        address: "45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF",
        solBalance: 0,
        usdcBalance: 5,
        usdtBalance: 0,
        assets: [],
      },
    });
    expect(plan.fundable).toBe(true);
    expect(plan.recommendedRoute?.kind).toBe("kora-gasless-solana-usdc");
    expect(plan.recommendedRoute?.gasAbstractionMode).toBe("kora-0-sol-spl-gas");
  });

  it("supports direct Solana USDT and direct Base USDC without swapping", () => {
    const plan = buildSmartFundingPlan({
      requiredSettlementAmount: 3.21,
      providerFeeUsd: 0.15,
      amountThb: 100,
      solanaWallet: {
        address: "45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF",
        solBalance: 0.02,
        usdcBalance: 0,
        usdtBalance: 5,
        assets: [],
      },
      evmWallet: {
        address: "0x49Df1177F036d3FB39B8Fd5bA95efeFCA5f86799",
        baseUsdcBalance: 10,
        ethBalanceBase: 0.001,
      },
    });
    expect(plan.fundable).toBe(true);
    expect(plan.recommendedRoute?.kind).toBe("direct-solana-usdt");
    expect(plan.routes.some((r) => r.kind === "direct-base-usdc" && r.available)).toBe(true);
  });

  it("never auto-selects frozen tokens for DFlow shortfall conversion", () => {
    const plan = buildSmartFundingPlan({
      requiredSettlementAmount: 5,
      providerFeeUsd: 0.25,
      amountThb: 150,
      solanaWallet: {
        address: "45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF",
        solBalance: 0.05,
        usdcBalance: 0,
        usdtBalance: 0,
        assets: [
          {
            mint: "FrozenMint111111111111111111111111111111111",
            symbol: "FRZ",
            name: "Frozen Token",
            decimals: 6,
            balanceUi: 100,
            isNativeSol: false,
            isFrozen: true,
            eligible: true,
            estimatedUsdcValue: 100,
          },
        ],
      },
    });
    expect(plan.fundable).toBe(false);
    expect(plan.routes).toHaveLength(0);
  });
});

describe("Workstream 05 — Direct EVM Settlement (Base USDC & BSC USDT)", () => {
  it("encodes ERC-20 transfer calldata accurately for 6-decimal Base USDC and 18-decimal BSC USDT", () => {
    const baseUnits = decimalAmountToBaseUnits(3.208019, 6);
    expect(baseUnits).toBe(3_208_019n);

    const bscUnits = decimalAmountToBaseUnits(3.208019, 18);
    expect(bscUnits).toBe(3_208_019_000_000_000_000n);

    const calldata = encodeErc20TransferCalldata(
      "0x000000000000000000000000000000000000dEaD",
      baseUnits
    );
    expect(calldata.startsWith("0xa9059cbb")).toBe(true);
    expect(calldata).toHaveLength(10 + 64 + 64);
  });

  it("keeps EVM direct execution behind EVM_DIRECT_PAYMENTS_ENABLED gate and requires verified identity for founder allowlist", () => {
    expect(isEvmDirectExecutionEnabled({})).toBe(false);
    expect(isEvmDirectExecutionEnabled({ EVM_DIRECT_PAYMENTS_ENABLED: "true" })).toBe(true);
    // Verified CDP email passes
    expect(
      isEvmDirectAuthorizedForUser(
        { id: "usr_123", email: "founder@bahtflow.app", authProvider: "coinbase-cdp-verified" },
        { EVM_FOUNDER_ALLOWLIST_EMAILS: "founder@bahtflow.app" }
      )
    ).toBe(true);
    // Unverified/spoofed email must NOT pass
    expect(
      isEvmDirectAuthorizedForUser(
        { id: "usr_456", email: "founder@bahtflow.app", authProvider: "external-ed25519-verified" },
        { EVM_FOUNDER_ALLOWLIST_EMAILS: "founder@bahtflow.app" }
      )
    ).toBe(false);
    expect(
      isEvmDirectAuthorizedForUser(
        { id: "usr_999", email: "public@example.com", authProvider: "coinbase-cdp-verified" },
        { EVM_FOUNDER_ALLOWLIST_EMAILS: "founder@bahtflow.app" }
      )
    ).toBe(false);
  });

  it("verifies on-chain Base USDC Transfer logs, confirmation depth, and rejects tampered receipts", () => {
    const baseUsdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    const from = "0x1111111111111111111111111111111111111111";
    const deposit = "0x2222222222222222222222222222222222222222";
    const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
    const padAddr = (a: string) => `0x${a.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
    const amountHex = `0x${(3_210_000n).toString(16).padStart(64, "0")}`;

    const ok = verifyEvmReceiptLogs({
      chain: "base",
      receipt: {
        status: "0x1",
        blockNumber: "0x100",
        from,
        logs: [
          {
            address: baseUsdc,
            topics: [transferTopic, padAddr(from), padAddr(deposit)],
            data: amountHex,
          },
        ],
      },
      currentBlockNumber: 0x101n, // 2 confirmations
      expectedFromAddress: from,
      expectedDepositAddress: deposit,
      expectedMinAmountUi: 3.21,
    });
    expect(ok.confirmed).toBe(true);
    expect(ok.confirmations).toBe(2);

    // Pending confirmation depth (1 < 2 required on Base)
    const pending = verifyEvmReceiptLogs({
      chain: "base",
      receipt: {
        status: "0x1",
        blockNumber: "0x100",
        from,
        logs: [
          {
            address: baseUsdc,
            topics: [transferTopic, padAddr(from), padAddr(deposit)],
            data: amountHex,
          },
        ],
      },
      currentBlockNumber: 0x100n, // 1 confirmation
      expectedFromAddress: from,
      expectedDepositAddress: deposit,
      expectedMinAmountUi: 3.21,
    });
    expect(pending.confirmed).toBe(false);
    expect(pending.pendingConfirmations).toBe(true);

    // Reverted tx must throw
    expect(() =>
      verifyEvmReceiptLogs({
        chain: "base",
        receipt: { status: "0x0", blockNumber: "0x100", from, logs: [] },
        currentBlockNumber: 0x105n,
        expectedFromAddress: from,
        expectedDepositAddress: deposit,
        expectedMinAmountUi: 3.21,
      })
    ).toThrow(/reverted/i);

    // Wrong token contract (spoofed ERC-20) must throw
    expect(() =>
      verifyEvmReceiptLogs({
        chain: "base",
        receipt: {
          status: "0x1",
          blockNumber: "0x100",
          from,
          logs: [
            {
              address: "0x9999999999999999999999999999999999999999",
              topics: [transferTopic, padAddr(from), padAddr(deposit)],
              data: amountHex,
            },
          ],
        },
        currentBlockNumber: 0x105n,
        expectedFromAddress: from,
        expectedDepositAddress: deposit,
        expectedMinAmountUi: 3.21,
      })
    ).toThrow(/Transfer log amount/i);
  });
});

describe("Pre-Pilot Concurrency, Replay Protection & Shared Budget Behavioral Tests", () => {
  it("enforces shared upstream API budget atomically under concurrent requests", async () => {
    const store = getBahtFlowStore();
    const bucket = `test:cg_budget:${Date.now()}`;
    const results = await Promise.all(
      Array.from({ length: 5 }, () => store.consumeSharedBudget(bucket, 3, 60_000))
    );
    const allowedCount = results.filter((r) => r.allowed).length;
    const deniedCount = results.filter((r) => !r.allowed).length;
    expect(allowedCount).toBe(3);
    expect(deniedCount).toBe(2);
  });

  it("prevents duplicate EVM transaction hash replay and duplicate idempotent order creation under concurrency", async () => {
    const store = getBahtFlowStore();
    const txNonce = `evm_tx:base:0x${"ab".repeat(32)}_${Date.now()}`;
    const [first, second] = await Promise.all([
      store.consumeNonce(txNonce, Date.now() + 60_000),
      store.consumeNonce(txNonce, Date.now() + 60_000),
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);

    const user = await store.resolveOrCreateUserForSession(`sess_conc_${Date.now()}`);
    const idemKey = `idem_conc_${Date.now()}`;
    const [ordA, ordB] = await Promise.all([
      store.createOrderIdempotent({
        userId: user.id,
        idempotencyKey: idemKey,
        environment: "testnet",
        provider: "gaian-sandbox",
        recipientName: "Test Merchant",
        maskedIdentifier: "081-xxx-5678",
        qrHash: "hash1234",
        amountThb: 56,
        settlementUsdc: 1.84,
        feeUsdc: 0.18,
        fxRate: 33.75,
      }),
      store.createOrderIdempotent({
        userId: user.id,
        idempotencyKey: idemKey,
        environment: "testnet",
        provider: "gaian-sandbox",
        recipientName: "Test Merchant",
        maskedIdentifier: "081-xxx-5678",
        qrHash: "hash1234",
        amountThb: 56,
        settlementUsdc: 1.84,
        feeUsdc: 0.18,
        fxRate: 33.75,
      }),
    ]);
    expect([ordA.created, ordB.created].filter(Boolean)).toHaveLength(1);
    expect(ordA.order.orderId).toBe(ordB.order.orderId);
  });
});

describe("Phase 4 Behavioral — CoinGecko Batching, Caching & Spendable Separation", () => {
  it("batches requests, caches subsequent calls, preserves unavailable prices, and separates spendableUsd", async () => {
    const prevKey = process.env.COINGECKO_API_KEY;
    const prevFetch = global.fetch;
    process.env.COINGECKO_API_KEY = "CG-test-behavioral-key";

    let fetchCalls = 0;
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      fetchCalls += 1;
      const url = String(input);
      if (url.includes("/simple/price")) {
        return new Response(
          JSON.stringify({
            solana: { usd: 60.5, thb: 2050, usd_24h_change: 1.5, last_updated_at: 1733740000 },
            "usd-coin": { usd: 1.0, thb: 33.9, usd_24h_change: 0.01, last_updated_at: 1733740000 },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/coins/solana/market_chart")) {
        return new Response(
          JSON.stringify({ prices: [[1733700000000, 59.0], [1733740000000, 60.5]] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const assets = [
        {
          chain: "solana" as const,
          addressOrMint: SOLANA_MAINNET_USDC_MINT,
          symbol: "USDC",
          name: "USD Coin",
          decimals: 6,
          balanceUi: 5,
          tokenStandard: "spl" as const,
          spendableForPromptPay: true,
        },
        {
          chain: "solana" as const,
          addressOrMint: "native",
          symbol: "SOL",
          name: "Solana",
          decimals: 9,
          balanceUi: 1,
          tokenStandard: "native" as const,
          spendableForPromptPay: false,
        },
        {
          chain: "solana" as const,
          addressOrMint: "UnknownMintBehavioralTest111111111111111111",
          symbol: "UNK",
          name: "Unknown Token",
          decimals: 6,
          balanceUi: 100,
          tokenStandard: "token-2022" as const,
          spendableForPromptPay: false,
        },
      ];

      const first = await valuatePortfolioAssets(assets);
      expect(first.available).toBe(true);
      expect(first.spendableUsd).toBe(5);
      expect(first.totalPortfolioUsd).toBe(65.5);
      expect(first.hasUnpricedAssets).toBe(true);
      expect(first.assets[2].usdPrice).toBeNull();
      expect(first.assets[2].priceStatus).toBe("unavailable");

      const callsAfterFirst = fetchCalls;
      const second = await valuatePortfolioAssets(assets);
      expect(second.totalPortfolioUsd).toBe(65.5);
      // Cached: zero extra network calls on immediate repeat
      expect(fetchCalls).toBe(callsAfterFirst);

      const chart = await getAssetHistoricalChart({
        chain: "solana",
        addressOrMint: "native",
        range: "7D",
      });
      expect(chart.available).toBe(true);
      expect(chart.points).toHaveLength(2);
    } finally {
      global.fetch = prevFetch;
      if (prevKey === undefined) delete process.env.COINGECKO_API_KEY;
      else process.env.COINGECKO_API_KEY = prevKey;
    }
  });
});

describe("Phase 4 Behavioral — Solana USDC & USDT Transaction Verification", () => {
  function buildSignedSplTx(params: {
    signer: Keypair;
    feePayer: Keypair;
    deposit: PublicKey;
    mint: string;
    amount: bigint;
    koraFee?: { koraPay: PublicKey; amount: bigint };
  }): string {
    const splProg = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
    const userAta = new PublicKey(deriveAssociatedTokenAddress(params.signer.publicKey.toBase58(), params.mint));
    const depAta = new PublicKey(deriveAssociatedTokenAddress(params.deposit.toBase58(), params.mint));

    const mkTransfer = (dst: PublicKey, amt: bigint) => {
      const data = Buffer.alloc(9);
      data.writeUInt8(3, 0);
      data.writeBigUInt64LE(amt, 1);
      return new TransactionInstruction({
        programId: splProg,
        keys: [
          { pubkey: userAta, isSigner: false, isWritable: true },
          { pubkey: dst, isSigner: false, isWritable: true },
          { pubkey: params.signer.publicKey, isSigner: true, isWritable: false },
        ],
        data,
      });
    };

    const tx = new Transaction({
      feePayer: params.feePayer.publicKey,
      recentBlockhash: "11111111111111111111111111111111",
    });
    tx.add(mkTransfer(depAta, params.amount));
    if (params.koraFee) {
      const koraAta = new PublicKey(
        deriveAssociatedTokenAddress(params.koraFee.koraPay.toBase58(), params.mint)
      );
      tx.add(mkTransfer(koraAta, params.koraFee.amount));
    }
    tx.partialSign(params.signer);
    return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
  }

  it("verifies signed direct USDT and Kora-sponsored USDT transfers and rejects mint mismatches", () => {
    const user = Keypair.generate();
    const deposit = Keypair.generate().publicKey;
    const koraPayer = Keypair.generate();

    const directUsdtB64 = buildSignedSplTx({
      signer: user,
      feePayer: user,
      deposit,
      mint: SOLANA_MAINNET_USDT_MINT,
      amount: 3_208_019n,
    });

    expect(() =>
      verifyDirectUsdcTransferTx({
        signedBase64: directUsdtB64,
        expectedUserAddress: user.publicKey.toBase58(),
        expectedDepositAddress: deposit.toBase58(),
        expectedTokenMint: SOLANA_MAINNET_USDT_MINT,
        expectedSettlementBaseUnits: 3_208_019n,
      })
    ).not.toThrow();

    // Reject if server expected USDC but user signed USDT
    expect(() =>
      verifyDirectUsdcTransferTx({
        signedBase64: directUsdtB64,
        expectedUserAddress: user.publicKey.toBase58(),
        expectedDepositAddress: deposit.toBase58(),
        expectedTokenMint: SOLANA_MAINNET_USDC_MINT,
        expectedSettlementBaseUnits: 3_208_019n,
      })
    ).toThrow();

    const koraUsdtB64 = buildSignedSplTx({
      signer: user,
      feePayer: koraPayer,
      deposit,
      mint: SOLANA_MAINNET_USDT_MINT,
      amount: 3_208_019n,
      koraFee: { koraPay: koraPayer.publicKey, amount: 425n },
    });

    const verified = verifySponsoredUsdcTransferTx({
      partiallySignedBase64: koraUsdtB64,
      expectedFeePayer: koraPayer.publicKey.toBase58(),
      expectedKoraPaymentAddress: koraPayer.publicKey.toBase58(),
      expectedUserAddress: user.publicKey.toBase58(),
      expectedDepositAddress: deposit.toBase58(),
      expectedTokenMint: SOLANA_MAINNET_USDT_MINT,
      expectedSettlementBaseUnits: 3_208_019n,
    });
    expect(verified.feeBaseUnits).toBe(425n);
  });
});
