import { describe, expect, it } from "vitest";
import {
  assertNoConcurrentInFlightOrder,
  assertPublicProductionAuthorized,
} from "@/lib/providers/gaian-production";
import {
  KoraSolanaSponsor,
  SOLANA_MAINNET_USDC_MINT,
  deriveAssociatedTokenAddress,
  verifyDirectUsdcTransferTx,
  verifySponsoredUsdcTransferTx,
} from "@/lib/gas-sponsor/candide-kora";
import {
  DFLOW_TOKENS,
  validateDFlowConversion,
  type DFlowQuote,
} from "@/lib/dflow/swap-engine";
import { buildLegacySplTransfersTx } from "@/lib/solana-wire";
import { quoteToken, verifyToken } from "@/lib/sandbox-guard";
import { Keypair, Transaction } from "@solana/web3.js";

const SAMPLE_CDP_WALLET = "6eFxgYafG4s1cX6UfPGqbtRfnsWh9GKhB4ER28zsWDLK";
const SAMPLE_EXTERNAL_WALLET = "JCVsKd4TMg1fvEs7rjf5YgLYbJfNC8Dwb4x1PchFkGM7";
const SAMPLE_PUBLIC_WALLET = "45LmeKA3QybuKpHDHosaE5Vo217eYWofiXg6pFaMWUrF";
const SAMPLE_GAIAN_USER_ID = "7e649ba0-517a-4966-87ef-9398d06f1094";

const VALID_ENV = {
  PRODUCTION_PAYMENTS_ENABLED: "true",
  GAIAN_PROD_API_KEY: "test_key",
  GAIAN_PROD_API_SECRET: "test_secret",
  PRODUCTION_MAX_THB: "1000",
  PRODUCTION_DAILY_USER_CAP_THB: "3000",
};

const VALID_PUBLIC_USER = {
  id: "usr_public_1",
  walletAddress: SAMPLE_CDP_WALLET,
  authProvider: "coinbase-cdp-verified",
  gaianProdUserId: SAMPLE_GAIAN_USER_ID,
};

describe("Public Mainnet Beta multi-user authorization & limits", () => {
  it("authorizes any verified Coinbase CDP or Ed25519 external wallet with linked Gaian KYC", () => {
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 500,
        user: VALID_PUBLIC_USER,
        dailySpentThb: 0,
        env: VALID_ENV,
      })
    ).not.toThrow();

    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 250,
        user: {
          id: "usr_public_2",
          walletAddress: SAMPLE_PUBLIC_WALLET,
          authProvider: "external-ed25519-verified",
          gaianProdUserId: "gaian-public-user-2",
        },
        dailySpentThb: 0,
        env: VALID_ENV,
      })
    ).not.toThrow();
  });

  it("blocks unverified phantom/solflare or devnet-local wallets", () => {
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 56,
        user: {
          ...VALID_PUBLIC_USER,
          walletAddress: SAMPLE_EXTERNAL_WALLET,
          authProvider: "phantom",
        },
        env: VALID_ENV,
      })
    ).toThrow(/verified wallet/i);

    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 100,
        user: { ...VALID_PUBLIC_USER, authProvider: "devnet-local" },
        env: VALID_ENV,
      })
    ).toThrow(/verified wallet/i);
  });

  it("enforces optional PRODUCTION_ALLOWLIST_WALLETS when configured", () => {
    const allowlistEnv = {
      ...VALID_ENV,
      PRODUCTION_ALLOWLIST_WALLETS: `${SAMPLE_CDP_WALLET},${SAMPLE_EXTERNAL_WALLET}`,
    };
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 100,
        user: { ...VALID_PUBLIC_USER, walletAddress: SAMPLE_PUBLIC_WALLET },
        env: allowlistEnv,
      })
    ).toThrow(/allowlist/i);
  });

  it("blocks users without a linked Gaian KYC user ID", () => {
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 100,
        user: { ...VALID_PUBLIC_USER, gaianProdUserId: null },
        env: VALID_ENV,
      })
    ).toThrow(/identity verification \(KYC\)/i);
  });

  it("enforces per-transaction and rolling 24h daily user caps", () => {
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 1001,
        user: VALID_PUBLIC_USER,
        env: VALID_ENV,
      })
    ).toThrow(/per-payment limit/i);

    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 500,
        user: VALID_PUBLIC_USER,
        dailySpentThb: 2600,
        env: VALID_ENV,
      })
    ).toThrow(/Daily payment limit reached/i);
  });

  it("blocks when PRODUCTION_PAYMENTS_ENABLED kill-switch is off", () => {
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 100,
        user: VALID_PUBLIC_USER,
        env: { ...VALID_ENV, PRODUCTION_PAYMENTS_ENABLED: "false" },
      })
    ).toThrow(/kill-switch/);
  });
});

describe("Candide Kora Mainnet vs Devnet isolation", () => {
  it("enforces Mainnet USDC mint when configured for mainnet", async () => {
    const mainnetSponsor = new KoraSolanaSponsor({ network: "mainnet" });
    expect(mainnetSponsor.info.id).toBe("candide-kora-solana-mainnet");
    await expect(
      mainnetSponsor.prepareSponsoredTransfer({
        chainId: 101,
        tokenMintOrAddress: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
        userAddress: SAMPLE_CDP_WALLET,
        depositAddress: SAMPLE_CDP_WALLET,
        amountBaseUnits: "1000000",
      })
    ).rejects.toThrow(/Solana Mainnet USDC/);
  });

  it("enforces Devnet USDC mint when configured for devnet", async () => {
    const devnetSponsor = new KoraSolanaSponsor();
    expect(devnetSponsor.info.id).toBe("candide-kora-solana-devnet");
    await expect(
      devnetSponsor.prepareSponsoredTransfer({
        chainId: 101,
        tokenMintOrAddress: SOLANA_MAINNET_USDC_MINT,
        userAddress: SAMPLE_CDP_WALLET,
        depositAddress: SAMPLE_CDP_WALLET,
        amountBaseUnits: "1000000",
      })
    ).rejects.toThrow(/Solana Devnet USDC/);
  });
});

describe("DFlow conversion balance & cap validation regressions", () => {
  const sampleQuote: DFlowQuote = {
    inputSymbol: "SOL",
    inputMint: DFLOW_TOKENS.SOL.mint,
    inputAmountAtomic: "500000000000",
    inputAmountUi: 500,
    outputSymbol: "USDC",
    outputMint: DFLOW_TOKENS.USDC.mint,
    outAmountAtomic: "29500000000",
    estimatedUsdc: 29500,
    minOutAmountAtomic: "29350000000",
    minExpectedUsdc: 29350,
    slippageBps: 50,
    priceImpactPct: 0.1,
    estimatedNetworkFeeSol: 0.0001,
    routeSummary: "DFlow JIT Router",
    transactionVersion: "v0",
    lastValidBlockHeight: null,
    unsignedTransactionBase64: "AQ==",
    apiTier: "production-key",
    environment: "mainnet-readonly",
    quotedAtMs: Date.now(),
  };

  it("rejects manual convert when requested amount exceeds available source balance", () => {
    expect(() =>
      validateDFlowConversion({
        quote: sampleQuote,
        availableSourceUi: 0,
      })
    ).toThrow(/Insufficient SOL balance/);
  });

  it("rejects auto-convert when output exceeds maxPerPaymentUsd cap", () => {
    expect(() =>
      validateDFlowConversion({
        quote: { ...sampleQuote, inputAmountUi: 1, minExpectedUsdc: 58 },
        availableSourceUi: 5,
        maxPerPaymentUsd: 25,
      })
    ).toThrow(/exceeds your per-payment cap/);
  });
});

describe("Founder pilot 100 THB cap, single-payment lock, quote binding & tx verification", () => {
  it("removes arbitrary app-level per-tx caps by default and enforces dynamic Gaian min + shared allowance", () => {
    const defaultCapEnv = {
      PRODUCTION_PAYMENTS_ENABLED: "true",
      GAIAN_PROD_API_KEY: "test_key",
      GAIAN_PROD_API_SECRET: "test_secret",
    };
    // Large single payment allowed when no arbitrary PRODUCTION_MAX_THB is set
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 15000,
        user: VALID_PUBLIC_USER,
        liveFxRate: 33.81,
        env: defaultCapEnv,
      })
    ).not.toThrow();
    // App-level checks allow any positive amount to reach Gaian's authoritative quote API
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 0,
        user: VALID_PUBLIC_USER,
        liveFxRate: 33.81,
        env: defaultCapEnv,
      })
    ).toThrow(/valid positive THB payment amount/i);
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 20,
        user: VALID_PUBLIC_USER,
        liveFxRate: 33.81,
        env: defaultCapEnv,
      })
    ).not.toThrow();
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 56,
        user: VALID_PUBLIC_USER,
        liveFxRate: 33.81,
        env: defaultCapEnv,
      })
    ).not.toThrow();
    // Shared tenant allowance cap ($5,000 default)
    expect(() =>
      assertPublicProductionAuthorized({
        amountThb: 500,
        user: VALID_PUBLIC_USER,
        globalSpentUsd: 4995,
        liveFxRate: 33.81,
        env: defaultCapEnv,
      })
    ).toThrow(/Platform shared allowance reached/i);
  });

  it("blocks concurrent in-flight orders while permitting sequential payments after settlement", () => {
    expect(() => assertNoConcurrentInFlightOrder([])).not.toThrow();
    expect(() =>
      assertNoConcurrentInFlightOrder([{ status: "MERCHANT_SETTLED", orderId: "ord_1" }])
    ).not.toThrow();
    expect(() =>
      assertNoConcurrentInFlightOrder([{ status: "EXPIRED", orderId: "ord_exp" }])
    ).not.toThrow();
    expect(() =>
      assertNoConcurrentInFlightOrder([{ status: "SUBMITTING", orderId: "ord_2" }])
    ).toThrow(/active payment in progress/i);
    expect(() =>
      assertNoConcurrentInFlightOrder([{ status: "FAILED_ONCHAIN_REFUND_NEEDED", orderId: "ord_3" }])
    ).toThrow(/active payment in progress/i);
  });

  it("binds quoteToken to session, quoteId, amountThb, and qrCode hash", () => {
    process.env.SANDBOX_SESSION_SECRET = "test_session_secret_123456";
    const token = quoteToken("sid1", "q1:100:abcd1234");
    expect(verifyToken(quoteToken("sid1", "q1:100:abcd1234"), token)).toBe(true);
    expect(verifyToken(quoteToken("sid1", "q1:50:abcd1234"), token)).toBe(false);
    expect(verifyToken(quoteToken("sid1", "q1:100:tampered"), token)).toBe(false);
  });

  it("verifies sponsored USDC transfer instructions and rejects destination/amount tampering", () => {
    const userKp = Keypair.generate();
    const feePayerKp = Keypair.generate();
    const depositKp = Keypair.generate();
    const koraPayKp = Keypair.generate();
    const attackerKp = Keypair.generate();
    const recentBlockhash = Keypair.generate().publicKey.toBase58();

    const userAddr = userKp.publicKey.toBase58();
    const feePayerAddr = feePayerKp.publicKey.toBase58();
    const depositAddr = depositKp.publicKey.toBase58();
    const koraPayAddr = koraPayKp.publicKey.toBase58();

    const userAta = deriveAssociatedTokenAddress(userAddr, SOLANA_MAINNET_USDC_MINT);
    const depositAta = deriveAssociatedTokenAddress(depositAddr, SOLANA_MAINNET_USDC_MINT);
    const koraPayAta = deriveAssociatedTokenAddress(koraPayAddr, SOLANA_MAINNET_USDC_MINT);
    const attackerAta = deriveAssociatedTokenAddress(
      attackerKp.publicKey.toBase58(),
      SOLANA_MAINNET_USDC_MINT
    );

    const buildSigned = (destAta: string, amount: bigint) => {
      const wire = buildLegacySplTransfersTx({
        feePayer: feePayerAddr,
        owner: userAddr,
        recentBlockhash,
        transfers: [
          { sourceAta: userAta, destinationAta: destAta, owner: userAddr, amountBaseUnits: amount },
          { sourceAta: userAta, destinationAta: koraPayAta, owner: userAddr, amountBaseUnits: 105294n },
        ],
      });
      const tx = Transaction.from(wire);
      tx.partialSign(userKp);
      return tx.serialize({ requireAllSignatures: false }).toString("base64");
    };

    const validTx = buildSigned(depositAta, 3205503n);
    const verified = verifySponsoredUsdcTransferTx({
      partiallySignedBase64: validTx,
      expectedFeePayer: feePayerAddr,
      expectedKoraPaymentAddress: koraPayAddr,
      expectedUserAddress: userAddr,
      expectedDepositAddress: depositAddr,
      expectedTokenMint: SOLANA_MAINNET_USDC_MINT,
      expectedSettlementBaseUnits: 3205503n,
    });
    expect(verified.feeBaseUnits).toBe(105294n);

    const tamperedDestTx = buildSigned(attackerAta, 3205503n);
    expect(() =>
      verifySponsoredUsdcTransferTx({
        partiallySignedBase64: tamperedDestTx,
        expectedFeePayer: feePayerAddr,
        expectedKoraPaymentAddress: koraPayAddr,
        expectedUserAddress: userAddr,
        expectedDepositAddress: depositAddr,
        expectedTokenMint: SOLANA_MAINNET_USDC_MINT,
        expectedSettlementBaseUnits: 3205503n,
      })
    ).toThrow(/destination ATA does not match/);

    const tamperedAmtTx = buildSigned(depositAta, 9999999n);
    expect(() =>
      verifySponsoredUsdcTransferTx({
        partiallySignedBase64: tamperedAmtTx,
        expectedFeePayer: feePayerAddr,
        expectedKoraPaymentAddress: koraPayAddr,
        expectedUserAddress: userAddr,
        expectedDepositAddress: depositAddr,
        expectedTokenMint: SOLANA_MAINNET_USDC_MINT,
        expectedSettlementBaseUnits: 3205503n,
      })
    ).toThrow(/amount does not match/);
  });

  it("verifies direct SOL-paid USDC transfer instructions and rejects tampering", () => {
    const userKp = Keypair.generate();
    const depositKp = Keypair.generate();
    const attackerKp = Keypair.generate();
    const recentBlockhash = Keypair.generate().publicKey.toBase58();
    const userAddr = userKp.publicKey.toBase58();
    const depositAddr = depositKp.publicKey.toBase58();
    const userAta = deriveAssociatedTokenAddress(userAddr, SOLANA_MAINNET_USDC_MINT);
    const depositAta = deriveAssociatedTokenAddress(depositAddr, SOLANA_MAINNET_USDC_MINT);
    const attackerAta = deriveAssociatedTokenAddress(
      attackerKp.publicKey.toBase58(),
      SOLANA_MAINNET_USDC_MINT
    );

    const buildDirectSigned = (destAta: string, amount: bigint) => {
      const wire = buildLegacySplTransfersTx({
        feePayer: userAddr,
        owner: userAddr,
        recentBlockhash,
        transfers: [
          { sourceAta: userAta, destinationAta: destAta, owner: userAddr, amountBaseUnits: amount },
        ],
      });
      const tx = Transaction.from(wire);
      tx.partialSign(userKp);
      return tx.serialize({ requireAllSignatures: false }).toString("base64");
    };

    const validDirect = buildDirectSigned(depositAta, 1839082n);
    expect(() =>
      verifyDirectUsdcTransferTx({
        signedBase64: validDirect,
        expectedUserAddress: userAddr,
        expectedDepositAddress: depositAddr,
        expectedTokenMint: SOLANA_MAINNET_USDC_MINT,
        expectedSettlementBaseUnits: 1839082n,
      })
    ).not.toThrow();

    const tamperedDirect = buildDirectSigned(attackerAta, 1839082n);
    expect(() =>
      verifyDirectUsdcTransferTx({
        signedBase64: tamperedDirect,
        expectedUserAddress: userAddr,
        expectedDepositAddress: depositAddr,
        expectedTokenMint: SOLANA_MAINNET_USDC_MINT,
        expectedSettlementBaseUnits: 1839082n,
      })
    ).toThrow(/do not match authenticated user or Gaian deposit/);
  });
});
