/**
 * Minimal, dependency-light Solana wire-format helpers for the sandbox payment flow.
 * Used to (1) inspect provider-built transactions before a wallet signs them and
 * (2) sign with the client-side Devnet test wallet. Legacy (non-versioned) messages only,
 * which is what Gaian's sandbox returns. No custom relaying or fee logic lives here.
 */

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((d) => B58[d]).join("");
}

export function base58Decode(str: string): Uint8Array {
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < str.length; i++) {
    const v = B58.indexOf(str[i]);
    if (v < 0) throw new Error("Invalid base58 character");
    let carry = v;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  out.set(bytes.reverse(), zeros);
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function readCompactU16(buf: Uint8Array, offset: number): [number, number] {
  let value = 0;
  let size = 0;
  for (;;) {
    const byte = buf[offset + size];
    value |= (byte & 0x7f) << (7 * size);
    size++;
    if ((byte & 0x80) === 0) break;
    if (size > 3) throw new Error("Invalid compact-u16");
  }
  return [value, size];
}

export interface DecodedLegacyTx {
  signatureCount: number;
  signaturesOffset: number;
  messageOffset: number;
  numRequiredSignatures: number;
  accountKeys: string[];
  blockhashOffset: number;
  recentBlockhash: string;
  feePayer: string;
  wire: Uint8Array;
}

export function decodeLegacyTransaction(wire: Uint8Array): DecodedLegacyTx {
  const [sigCount, sigLen] = readCompactU16(wire, 0);
  const signaturesOffset = sigLen;
  const messageOffset = sigLen + sigCount * 64;
  if (wire[messageOffset] & 0x80) {
    throw new Error("Versioned transactions are not supported by the sandbox signer.");
  }
  const numRequiredSignatures = wire[messageOffset];
  const [keyCount, keyLen] = readCompactU16(wire, messageOffset + 3);
  const keysStart = messageOffset + 3 + keyLen;
  const accountKeys: string[] = [];
  for (let i = 0; i < keyCount; i++) {
    accountKeys.push(base58Encode(wire.slice(keysStart + i * 32, keysStart + (i + 1) * 32)));
  }
  const blockhashOffset = keysStart + keyCount * 32;
  return {
    signatureCount: sigCount,
    signaturesOffset,
    messageOffset,
    numRequiredSignatures,
    accountKeys,
    blockhashOffset,
    recentBlockhash: base58Encode(wire.slice(blockhashOffset, blockhashOffset + 32)),
    feePayer: accountKeys[0],
    wire,
  };
}

/** Returns a copy with a fresh recent blockhash and all signatures cleared. */
export function withRecentBlockhash(tx: DecodedLegacyTx, blockhash: string): Uint8Array {
  const out = new Uint8Array(tx.wire);
  out.set(base58Decode(blockhash), tx.blockhashOffset);
  out.fill(0, tx.signaturesOffset, tx.messageOffset);
  return out;
}

/** Places an ed25519 signature for `signer` (must be one of the required signers). */
export function attachSignature(
  wire: Uint8Array,
  signer: string,
  sign: (message: Uint8Array) => Uint8Array
): Uint8Array {
  const tx = decodeLegacyTransaction(wire);
  const index = tx.accountKeys.indexOf(signer);
  if (index < 0 || index >= tx.numRequiredSignatures) {
    throw new Error("Wallet is not a required signer of this transaction.");
  }
  const out = new Uint8Array(wire);
  const sig = sign(out.slice(tx.messageOffset));
  out.set(sig, tx.signaturesOffset + index * 64);
  return out;
}

function encodeCompactU16(n: number): number[] {
  const out: number[] = [];
  let rem = n;
  for (;;) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    elem |= 0x80;
    out.push(elem);
  }
  return out;
}

export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export interface SplTransferSpec {
  sourceAta: string;
  destinationAta: string;
  owner: string;
  amountBaseUnits: bigint;
}

/**
 * Builds a canonical unsigned Solana legacy transaction containing one or more
 * SPL Token `Transfer` instructions (opcode 3) with a separate `feePayer`.
 * Account key order matches Solana's required ordering:
 *   writable signers -> readonly signers -> writable non-signers -> readonly non-signers.
 */
export function buildLegacySplTransfersTx(params: {
  feePayer: string;
  owner: string;
  recentBlockhash: string;
  transfers: SplTransferSpec[];
}): Uint8Array {
  const samePayer = params.feePayer === params.owner;
  const writableSigners = samePayer ? [params.feePayer] : [params.feePayer];
  const readonlySigners = samePayer ? [] : [params.owner];

  const writableNonSigners: string[] = [];
  const addWritable = (k: string) => {
    if (
      !writableSigners.includes(k) &&
      !readonlySigners.includes(k) &&
      !writableNonSigners.includes(k)
    ) {
      writableNonSigners.push(k);
    }
  };
  for (const t of params.transfers) {
    addWritable(t.sourceAta);
    addWritable(t.destinationAta);
  }
  const readonlyNonSigners = [SPL_TOKEN_PROGRAM_ID];

  const accountKeys = [
    ...writableSigners,
    ...readonlySigners,
    ...writableNonSigners,
    ...readonlyNonSigners,
  ];
  const keyIndex = (k: string) => {
    const idx = accountKeys.indexOf(k);
    if (idx < 0) throw new Error(`Missing account key ${k}`);
    return idx;
  };

  const numRequiredSignatures = writableSigners.length + readonlySigners.length;
  const numReadonlySignedAccounts = readonlySigners.length;
  const numReadonlyUnsignedAccounts = readonlyNonSigners.length;

  const bytes: number[] = [];
  // Signature placeholder array (all zeros)
  bytes.push(...encodeCompactU16(numRequiredSignatures));
  for (let i = 0; i < numRequiredSignatures * 64; i++) bytes.push(0);

  // Message header
  bytes.push(numRequiredSignatures, numReadonlySignedAccounts, numReadonlyUnsignedAccounts);

  // Account keys
  bytes.push(...encodeCompactU16(accountKeys.length));
  for (const k of accountKeys) {
    const raw = base58Decode(k);
    if (raw.length !== 32) throw new Error(`Invalid pubkey length for ${k}`);
    bytes.push(...raw);
  }

  // Recent blockhash (32 bytes)
  const bh = base58Decode(params.recentBlockhash);
  if (bh.length !== 32) throw new Error("Invalid recentBlockhash length");
  bytes.push(...bh);

  // Instructions
  bytes.push(...encodeCompactU16(params.transfers.length));
  const progIdx = keyIndex(SPL_TOKEN_PROGRAM_ID);
  for (const t of params.transfers) {
    const srcIdx = keyIndex(t.sourceAta);
    const dstIdx = keyIndex(t.destinationAta);
    const ownIdx = keyIndex(t.owner);
    // SPL Token Transfer instruction data: [3, u64 little-endian]
    const data = new Uint8Array(9);
    data[0] = 3;
    const view = new DataView(data.buffer);
    view.setBigUint64(1, t.amountBaseUnits, true);

    bytes.push(progIdx);
    bytes.push(...encodeCompactU16(3), srcIdx, dstIdx, ownIdx);
    bytes.push(...encodeCompactU16(data.length), ...data);
  }

  return new Uint8Array(bytes);
}

/** Pre-sign safety checks on a provider-built or Kora-sponsored sandbox transaction. */
export function inspectSandboxSolanaTx(
  tx: DecodedLegacyTx,
  expected: { payer: string; mint?: string; feePayer?: string }
): string[] {
  const problems: string[] = [];
  const expectedFeePayer = expected.feePayer ?? expected.payer;
  const isSponsored = expectedFeePayer !== expected.payer;

  if (tx.feePayer !== expectedFeePayer) {
    problems.push(`Fee payer ${tx.feePayer} does not match expected fee payer.`);
  }
  if (!tx.accountKeys.slice(0, tx.numRequiredSignatures).includes(expected.payer)) {
    problems.push("Connected wallet is not a required signer of this transaction.");
  }
  if (isSponsored) {
    if (tx.numRequiredSignatures !== 2) {
      problems.push(`Expected 2 signers for sponsored tx, got ${tx.numRequiredSignatures}.`);
    }
    if (!tx.accountKeys.includes(SPL_TOKEN_PROGRAM_ID)) {
      problems.push("Sponsored transaction does not invoke the SPL Token program.");
    }
  } else {
    if (tx.numRequiredSignatures !== 1) {
      problems.push(`Unexpected number of required signers (${tx.numRequiredSignatures}).`);
    }
    if (expected.mint && !tx.accountKeys.includes(expected.mint)) {
      problems.push("Transaction does not reference the expected Devnet USDC mint.");
    }
  }
  return problems;
}
