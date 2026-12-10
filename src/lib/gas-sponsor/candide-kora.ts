import crypto from "crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import {
  SPL_TOKEN_PROGRAM_ID,
  base58Decode,
  base58Encode,
  buildLegacySplTransfersTx,
} from "../solana-wire";
import type {
  GasSponsorAdapter,
  GasSponsorInfo,
  PrepareSponsoredTransferRequest,
  PreparedSponsoredTransfer,
  SponsoredSubmissionResult,
} from "./types";

const ATA_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SOLANA_DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const SOLANA_MAINNET_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOLANA_MAINNET_USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

/**
 * Managed Kora JSON-RPC endpoint (defaults to Candide's public Solana Devnet Kora).
 * Swap KORA_SOLANA_DEVNET_URL / KORA_SOLANA_MAINNET_URL to another Kora operator with zero code changes.
 */
const DEFAULT_KORA_DEVNET_URL = "https://api.candide.dev/public/v3/solana-devnet";
const DEFAULT_KORA_MAINNET_URL = "https://api.candide.dev/public/v3/solana";

function isOnEd25519Curve(bytes: Uint8Array): boolean {
  try {
    ed25519.Point.fromBytes(bytes);
    return true;
  } catch {
    return false;
  }
}

export function deriveAssociatedTokenAddress(ownerAddress: string, mintAddress: string): string {
  const owner = base58Decode(ownerAddress);
  const tokenProgram = base58Decode(SPL_TOKEN_PROGRAM_ID);
  const mint = base58Decode(mintAddress);
  const ataProgram = base58Decode(ATA_PROGRAM_ID);
  const marker = Buffer.from("ProgramDerivedAddress");

  for (let nonce = 255; nonce >= 0; nonce--) {
    const hash = crypto.createHash("sha256");
    hash.update(owner);
    hash.update(tokenProgram);
    hash.update(mint);
    hash.update(Buffer.from([nonce]));
    hash.update(ataProgram);
    hash.update(marker);
    const digest = hash.digest();
    if (!isOnEd25519Curve(digest)) {
      return base58Encode(digest);
    }
  }
  throw new Error("Could not derive Solana Associated Token Account PDA.");
}

async function koraRpc<T>(endpoint: string, method: string, params: unknown): Promise<T> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = (await res.json()) as {
    result?: T;
    error?: { code?: number; message?: string; data?: unknown };
  };
  if (json.error) {
    throw new Error(`Kora ${method} failed: ${json.error.message || JSON.stringify(json.error)}`);
  }
  if (json.result === undefined) {
    throw new Error(`Kora ${method} returned an empty result.`);
  }
  return json.result;
}

export class KoraSolanaSponsor implements GasSponsorAdapter {
  private readonly endpoint: string;
  private readonly network: "devnet" | "mainnet";
  private readonly expectedUsdcMint: string;

  readonly info: GasSponsorInfo;

  constructor(config?: string | { network?: "devnet" | "mainnet"; endpoint?: string }) {
    const opts = typeof config === "string" ? { endpoint: config } : config ?? {};
    this.network = opts.network === "mainnet" ? "mainnet" : "devnet";
    if (this.network === "mainnet") {
      this.endpoint =
        opts.endpoint || process.env.KORA_SOLANA_MAINNET_URL || DEFAULT_KORA_MAINNET_URL;
      this.expectedUsdcMint = SOLANA_MAINNET_USDC_MINT;
      this.info = {
        id: "candide-kora-solana-mainnet",
        displayName: "Candide Hosted Kora Mainnet (0-SOL — Pay Gas in USDC)",
        chainFamily: "solana",
        chainId: 101,
        testnetNetwork: "solana:mainnet",
        mode: "user-pays-stablecoin",
        available: true,
        externalWalletCompatible: true,
        description:
          "Managed Kora fee payer covers Solana Mainnet SOL fees; user pays USDC fee atomically in the same transaction (0 SOL required, requires existing USDC ATA).",
      };
    } else {
      this.endpoint = opts.endpoint || process.env.KORA_SOLANA_DEVNET_URL || DEFAULT_KORA_DEVNET_URL;
      this.expectedUsdcMint = SOLANA_DEVNET_USDC_MINT;
      this.info = {
        id: "candide-kora-solana-devnet",
        displayName: "Candide Hosted Kora (0-SOL Gasless — Pay Gas in USDC)",
        chainFamily: "solana",
        chainId: 101,
        testnetNetwork: "solana:devnet",
        mode: "user-pays-stablecoin",
        available: true,
        externalWalletCompatible: true,
        description:
          "Managed Kora fee payer covers Solana Devnet SOL fees; user pays ~0.0014 USDC atomically in the same transaction (0 SOL required).",
      };
    }
  }

  async prepareSponsoredTransfer(
    req: PrepareSponsoredTransferRequest
  ): Promise<PreparedSponsoredTransfer> {
    if (this.network === "devnet" && req.chainId !== 101) {
      throw new Error("KoraSolanaSponsor only supports Solana Devnet (chainId 101) in sandbox.");
    }
    const allowedMints =
      this.network === "mainnet"
        ? new Set([SOLANA_MAINNET_USDC_MINT, SOLANA_MAINNET_USDT_MINT])
        : new Set([this.expectedUsdcMint]);
    if (!allowedMints.has(req.tokenMintOrAddress)) {
      throw new Error(
        this.network === "mainnet"
          ? "Mainnet Kora sponsorship supports Solana Mainnet USDC and USDT only."
          : "Sandbox Kora sponsorship is strictly locked to Solana Devnet USDC."
      );
    }

    const amountBase = BigInt(req.amountBaseUnits);
    if (amountBase <= 0n) {
      throw new Error("Transfer amount must be positive.");
    }

    // 1. Fetch Candide Kora managed fee-payer & fresh Devnet blockhash
    const [payerInfo, bhInfo] = await Promise.all([
      koraRpc<{ signer_address: string; payment_address: string }>(
        this.endpoint,
        "getPayerSigner",
        []
      ),
      koraRpc<{ blockhash: string }>(this.endpoint, "getBlockhash", []),
    ]);

    const userAta = deriveAssociatedTokenAddress(req.userAddress, req.tokenMintOrAddress);
    const depositAta = deriveAssociatedTokenAddress(req.depositAddress, req.tokenMintOrAddress);
    const koraPaymentAta = deriveAssociatedTokenAddress(
      payerInfo.payment_address,
      req.tokenMintOrAddress
    );

    // 2. Build placeholder 2-instruction tx (settlement transfer + 1 micro-USDC fee placeholder)
    //    so Kora can estimate the exact USDC fee required for this transaction.
    const placeholderWire = buildLegacySplTransfersTx({
      feePayer: payerInfo.signer_address,
      owner: req.userAddress,
      recentBlockhash: bhInfo.blockhash,
      transfers: [
        {
          sourceAta: userAta,
          destinationAta: depositAta,
          owner: req.userAddress,
          amountBaseUnits: amountBase,
        },
        {
          sourceAta: userAta,
          destinationAta: koraPaymentAta,
          owner: req.userAddress,
          amountBaseUnits: 1n,
        },
      ],
    });

    const est = await koraRpc<{
      fee_in_lamports: number;
      fee_in_token: number | string;
    }>(this.endpoint, "estimateTransactionFee", {
      transaction: Buffer.from(placeholderWire).toString("base64"),
      fee_token: req.tokenMintOrAddress,
    });

    const feeInToken = BigInt(est.fee_in_token);
    if (feeInToken <= 0n) {
      throw new Error("Kora returned an invalid fee estimate.");
    }

    // 3. Build final unsigned tx with the exact estimated USDC reimbursement
    const finalWire = buildLegacySplTransfersTx({
      feePayer: payerInfo.signer_address,
      owner: req.userAddress,
      recentBlockhash: bhInfo.blockhash,
      transfers: [
        {
          sourceAta: userAta,
          destinationAta: depositAta,
          owner: req.userAddress,
          amountBaseUnits: amountBase,
        },
        {
          sourceAta: userAta,
          destinationAta: koraPaymentAta,
          owner: req.userAddress,
          amountBaseUnits: feeInToken,
        },
      ],
    });

    return {
      sponsorId: this.info.id,
      mode: this.info.mode,
      feePayerAddress: payerInfo.signer_address,
      feeRecipientAddress: payerInfo.payment_address,
      estimatedFeeLamports: est.fee_in_lamports,
      estimatedUserFeeUsdc: (Number(feeInToken) / 1e6).toFixed(6),
      estimatedUserFeeBaseUnits: feeInToken.toString(),
      recentBlockhash: bhInfo.blockhash,
      unsignedTransactionBase64: Buffer.from(finalWire).toString("base64"),
    };
  }

  async submitPartiallySigned(partiallySignedBase64: string): Promise<SponsoredSubmissionResult> {
    const sent = await koraRpc<{ signature: string; signer_pubkey: string }>(
      this.endpoint,
      "signAndSendTransaction",
      { transaction: partiallySignedBase64 }
    );
    return {
      sponsorId: this.info.id,
      onChainTxHash: sent.signature,
      feePayerAddress: sent.signer_pubkey,
    };
  }

  async getPayerInfo(): Promise<{ signer_address: string; payment_address: string }> {
    return koraRpc<{ signer_address: string; payment_address: string }>(
      this.endpoint,
      "getPayerSigner",
      []
    );
  }
}

export function verifySponsoredUsdcTransferTx(params: {
  partiallySignedBase64: string;
  expectedFeePayer: string;
  expectedKoraPaymentAddress: string;
  expectedUserAddress: string;
  expectedDepositAddress: string;
  expectedTokenMint: string;
  expectedSettlementBaseUnits: bigint;
  maxFeeBaseUnits?: bigint;
}): { feeBaseUnits: bigint } {
  const maxFee = params.maxFeeBaseUnits ?? 1_000_000n; // 1.00 USDC hard ceiling
  const raw = Buffer.from(params.partiallySignedBase64, "base64");
  const tx = Transaction.from(raw);

  if (tx.feePayer?.toBase58() !== params.expectedFeePayer) {
    throw new Error("Transaction feePayer does not match Candide Kora signer.");
  }
  if (tx.instructions.length !== 2) {
    throw new Error("Sponsored transaction must contain exactly 2 SPL transfer instructions.");
  }

  const userAta = deriveAssociatedTokenAddress(params.expectedUserAddress, params.expectedTokenMint);
  const depositAta = deriveAssociatedTokenAddress(params.expectedDepositAddress, params.expectedTokenMint);
  const koraPaymentAta = deriveAssociatedTokenAddress(
    params.expectedKoraPaymentAddress,
    params.expectedTokenMint
  );

  const parseSplTransfer = (ixIndex: number) => {
    const ix = tx.instructions[ixIndex];
    if (ix.programId.toBase58() !== SPL_TOKEN_PROGRAM_ID) {
      throw new Error(`Instruction ${ixIndex} is not an SPL Token instruction.`);
    }
    if (ix.data.length !== 9 || ix.data[0] !== 3) {
      throw new Error(`Instruction ${ixIndex} is not an SPL Token Transfer.`);
    }
    if (ix.keys.length < 3) {
      throw new Error(`Instruction ${ixIndex} has invalid account keys.`);
    }
    const source = ix.keys[0].pubkey.toBase58();
    const destination = ix.keys[1].pubkey.toBase58();
    const owner = ix.keys[2].pubkey.toBase58();
    if (source !== userAta || owner !== params.expectedUserAddress || !ix.keys[2].isSigner) {
      throw new Error(`Instruction ${ixIndex} source/owner does not match authenticated user.`);
    }
    const amount = ix.data.readBigUInt64LE(1);
    return { destination, amount };
  };

  const settlementIx = parseSplTransfer(0);
  if (settlementIx.destination !== depositAta) {
    throw new Error("Settlement destination ATA does not match Gaian order deposit address.");
  }
  if (settlementIx.amount !== params.expectedSettlementBaseUnits) {
    throw new Error("Settlement amount does not match Gaian order amount.");
  }

  const feeIx = parseSplTransfer(1);
  if (feeIx.destination !== koraPaymentAta) {
    throw new Error("Fee destination ATA does not match Candide Kora payment address.");
  }
  if (feeIx.amount <= 0n || feeIx.amount > maxFee) {
    throw new Error("Kora fee amount is out of allowed bounds.");
  }

  const userSig = tx.signatures.find(
    (s) => s.publicKey.toBase58() === params.expectedUserAddress
  );
  if (!userSig?.signature || userSig.signature.every((b) => b === 0)) {
    throw new Error("Missing user signature on sponsored transaction.");
  }

  return { feeBaseUnits: feeIx.amount };
}

export async function prepareDirectMainnetUsdcTransfer(params: {
  rpcUrl?: string;
  userAddress: string;
  depositAddress: string;
  amountBaseUnits: string;
  tokenMint?: string;
}): Promise<{
  gasMethod: "direct-sol";
  feePayerAddress: string;
  estimatedFeeLamports: number;
  estimatedUserFeeUsdc: string;
  depositAtaExists: boolean;
  recentBlockhash: string;
  unsignedTransactionBase64: string;
}> {
  const rpcUrl =
    params.rpcUrl || process.env.SOLANA_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com";
  const conn = new Connection(rpcUrl, "confirmed");

  const mintStr = params.tokenMint || SOLANA_MAINNET_USDC_MINT;
  const userPk = new PublicKey(params.userAddress);
  const depositPk = new PublicKey(params.depositAddress);
  const mintPk = new PublicKey(mintStr);
  const splTokenPk = new PublicKey(SPL_TOKEN_PROGRAM_ID);
  const ataProgramPk = new PublicKey(ATA_PROGRAM_ID);
  const systemProgramPk = new PublicKey("11111111111111111111111111111111");

  const userAtaPk = new PublicKey(
    deriveAssociatedTokenAddress(params.userAddress, mintStr)
  );
  const depositAtaPk = new PublicKey(
    deriveAssociatedTokenAddress(params.depositAddress, mintStr)
  );

  const [depositAtaInfo, bh] = await Promise.all([
    conn.getAccountInfo(depositAtaPk, "confirmed"),
    conn.getLatestBlockhash("confirmed"),
  ]);

  const tx = new Transaction({
    feePayer: userPk,
    recentBlockhash: bh.blockhash,
  });

  if (!depositAtaInfo) {
    // CreateIdempotent (instruction index 1 on Associated Token Account Program)
    tx.add(
      new TransactionInstruction({
        programId: ataProgramPk,
        keys: [
          { pubkey: userPk, isSigner: true, isWritable: true },
          { pubkey: depositAtaPk, isSigner: false, isWritable: true },
          { pubkey: depositPk, isSigner: false, isWritable: false },
          { pubkey: mintPk, isSigner: false, isWritable: false },
          { pubkey: systemProgramPk, isSigner: false, isWritable: false },
          { pubkey: splTokenPk, isSigner: false, isWritable: false },
        ],
        data: Buffer.from([1]),
      })
    );
  }

  const transferData = Buffer.alloc(9);
  transferData.writeUInt8(3, 0);
  transferData.writeBigUInt64LE(BigInt(params.amountBaseUnits), 1);
  tx.add(
    new TransactionInstruction({
      programId: splTokenPk,
      keys: [
        { pubkey: userAtaPk, isSigner: false, isWritable: true },
        { pubkey: depositAtaPk, isSigner: false, isWritable: true },
        { pubkey: userPk, isSigner: true, isWritable: false },
      ],
      data: transferData,
    })
  );

  const feeRes = await conn.getFeeForMessage(tx.compileMessage(), "confirmed");
  const baseFeeLamports = feeRes?.value ?? 5000;
  const rentLamports = depositAtaInfo ? 0 : 2_039_280;

  return {
    gasMethod: "direct-sol",
    feePayerAddress: params.userAddress,
    estimatedFeeLamports: baseFeeLamports + rentLamports,
    estimatedUserFeeUsdc: "0.000000",
    depositAtaExists: Boolean(depositAtaInfo),
    recentBlockhash: bh.blockhash,
    unsignedTransactionBase64: tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
  };
}

const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";
const PHANTOM_LIGHTHOUSE_PROGRAM_ID = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";

export function verifyDirectUsdcTransferTx(params: {
  signedBase64: string;
  expectedUserAddress: string;
  expectedDepositAddress: string;
  expectedTokenMint: string;
  expectedSettlementBaseUnits: bigint;
}): void {
  const raw = Buffer.from(params.signedBase64, "base64");
  const tx = Transaction.from(raw);
  if (tx.feePayer?.toBase58() !== params.expectedUserAddress) {
    throw new Error("Direct transaction feePayer must match authenticated user.");
  }

  // Allow safe, non-value-moving wallet-injected ComputeBudget / Lighthouse guard instructions
  const coreIxs = [];
  let computeBudgetCount = 0;
  let lighthouseCount = 0;
  for (const ix of tx.instructions) {
    const prog = ix.programId.toBase58();
    if (prog === COMPUTE_BUDGET_PROGRAM_ID) {
      if (ix.keys.length !== 0) {
        throw new Error("ComputeBudget instruction must not reference accounts.");
      }
      computeBudgetCount += 1;
      if (computeBudgetCount > 3) {
        throw new Error("Too many ComputeBudget instructions in direct transaction.");
      }
      continue;
    }
    if (prog === PHANTOM_LIGHTHOUSE_PROGRAM_ID) {
      if (ix.keys.some((k) => k.isWritable)) {
        throw new Error("Lighthouse guard instruction must not mark accounts writable.");
      }
      lighthouseCount += 1;
      if (lighthouseCount > 2) {
        throw new Error("Too many Lighthouse guard instructions in direct transaction.");
      }
      continue;
    }
    coreIxs.push(ix);
  }

  if (coreIxs.length < 1 || coreIxs.length > 2) {
    throw new Error("Direct transaction must contain 1 transfer (or ATA create + transfer).");
  }

  const userAta = deriveAssociatedTokenAddress(params.expectedUserAddress, params.expectedTokenMint);
  const depositAta = deriveAssociatedTokenAddress(params.expectedDepositAddress, params.expectedTokenMint);

  let transferIx = coreIxs[0];
  if (coreIxs.length === 2) {
    const createIx = coreIxs[0];
    if (createIx.programId.toBase58() !== ATA_PROGRAM_ID) {
      throw new Error("First instruction in 2-ix direct tx must be Associated Token Account create.");
    }
    if (createIx.keys[1]?.pubkey.toBase58() !== depositAta) {
      throw new Error("ATA creation target does not match Gaian deposit ATA.");
    }
    transferIx = coreIxs[1];
  }

  if (transferIx.programId.toBase58() !== SPL_TOKEN_PROGRAM_ID) {
    throw new Error("Transfer instruction must invoke SPL Token Program.");
  }
  if (transferIx.data.length !== 9 || transferIx.data[0] !== 3) {
    throw new Error("Instruction must be an SPL Token Transfer.");
  }
  if (
    transferIx.keys[0]?.pubkey.toBase58() !== userAta ||
    transferIx.keys[1]?.pubkey.toBase58() !== depositAta ||
    transferIx.keys[2]?.pubkey.toBase58() !== params.expectedUserAddress ||
    !transferIx.keys[2]?.isSigner
  ) {
    throw new Error("Direct transfer accounts do not match authenticated user or Gaian deposit.");
  }
  if (transferIx.data.readBigUInt64LE(1) !== params.expectedSettlementBaseUnits) {
    throw new Error("Direct transfer amount does not match Gaian order amount.");
  }
  const userSig = tx.signatures.find(
    (s) => s.publicKey.toBase58() === params.expectedUserAddress
  );
  if (!userSig?.signature || userSig.signature.every((b) => b === 0)) {
    throw new Error("Missing user signature on direct transaction.");
  }
}
