import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  assertProductionDisabled,
  checkAccessCode,
  checkSameOrigin,
  newSession,
  orderToken,
  quoteToken,
  readSession,
  verifyToken,
} from "../lib/sandbox-guard";
import {
  attachSignature,
  base58Encode,
  buildLegacySplTransfersTx,
  decodeLegacyTransaction,
  inspectSandboxSolanaTx,
  withRecentBlockhash,
} from "../lib/solana-wire";
import { deriveAssociatedTokenAddress } from "../lib/gas-sponsor/candide-kora";

describe("sandbox-guard isolation and protection", () => {
  const prevSecret = process.env.SANDBOX_SESSION_SECRET;
  const prevCode = process.env.SANDBOX_ACCESS_CODE;
  const prevProd = process.env.BAHTFLOW_ENABLE_PRODUCTION_PAYMENTS;

  beforeEach(() => {
    process.env.SANDBOX_SESSION_SECRET = "unit-test-secret-key-0123456789abcdef";
    delete process.env.SANDBOX_ACCESS_CODE;
    delete process.env.BAHTFLOW_ENABLE_PRODUCTION_PAYMENTS;
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.SANDBOX_SESSION_SECRET;
    else process.env.SANDBOX_SESSION_SECRET = prevSecret;
    if (prevCode === undefined) delete process.env.SANDBOX_ACCESS_CODE;
    else process.env.SANDBOX_ACCESS_CODE = prevCode;
    if (prevProd === undefined) delete process.env.BAHTFLOW_ENABLE_PRODUCTION_PAYMENTS;
    else process.env.BAHTFLOW_ENABLE_PRODUCTION_PAYMENTS = prevProd;
  });

  it("issues and verifies signed session cookies and rejects tampered cookies", () => {
    const { sid, cookie } = newSession();
    const rawCookie = cookie.split(";")[0];
    const req = new Request("https://preview.bahtflow.test/api/gaian/sandbox", {
      headers: { cookie: rawCookie },
    });
    expect(readSession(req)).toBe(sid);

    const tampered = new Request("https://preview.bahtflow.test/api/gaian/sandbox", {
      headers: { cookie: rawCookie.replace(/\.[^;]+$/, ".tamperedSig") },
    });
    expect(readSession(tampered)).toBeNull();
  });

  it("isolates quote and order ownership across sessions", () => {
    const s1 = newSession().sid;
    const s2 = newSession().sid;
    const qid = "11111111-1111-4111-8111-111111111111";
    const oid = "22222222-2222-4222-8222-222222222222";

    const qTok1 = quoteToken(s1, qid);
    const oTok1 = orderToken(s1, oid);

    expect(verifyToken(quoteToken(s1, qid), qTok1)).toBe(true);
    expect(verifyToken(quoteToken(s2, qid), qTok1)).toBe(false);
    expect(verifyToken(orderToken(s1, oid), oTok1)).toBe(true);
    expect(verifyToken(orderToken(s2, oid), oTok1)).toBe(false);
  });

  it("enforces optional SANDBOX_ACCESS_CODE and blocks cross-origin requests", () => {
    process.env.SANDBOX_ACCESS_CODE = "top-secret-preview";
    const bad = new Request("https://preview.bahtflow.test/api/gaian/sandbox", {
      headers: { "x-sandbox-access": "wrong" },
    });
    const good = new Request("https://preview.bahtflow.test/api/gaian/sandbox", {
      headers: { "x-sandbox-access": "top-secret-preview" },
    });
    expect(checkAccessCode(bad)).toBe(false);
    expect(checkAccessCode(good)).toBe(true);

    const cross = new Request("https://preview.bahtflow.test/api/gaian/sandbox", {
      headers: { host: "preview.bahtflow.test", origin: "https://evil.example" },
    });
    const same = new Request("https://preview.bahtflow.test/api/gaian/sandbox", {
      headers: { host: "preview.bahtflow.test", origin: "https://preview.bahtflow.test" },
    });
    expect(checkSameOrigin(cross)).toBe(false);
    expect(checkSameOrigin(same)).toBe(true);
  });

  it("hard-blocks production settlement flag", () => {
    expect(() => assertProductionDisabled()).not.toThrow();
    process.env.BAHTFLOW_ENABLE_PRODUCTION_PAYMENTS = "true";
    expect(() => assertProductionDisabled()).toThrow(/Production payments are disabled/);
  });
});

describe("solana-wire transaction inspection and signing", () => {
  it("decodes, refreshes blockhash, signs, and verifies a legacy Solana transaction", () => {
    const secret = ed25519.utils.randomSecretKey();
    const pub = ed25519.getPublicKey(secret);
    const payer = base58Encode(pub);
    const mintBytes = new Uint8Array(32).fill(7);
    const mint = base58Encode(mintBytes);
    const oldBh = new Uint8Array(32).fill(1);
    const newBh = base58Encode(new Uint8Array(32).fill(2));

    // Minimal valid legacy tx: 1 empty sig (64B) + header(3B) + 2 keys(64B) + blockhash(32B) + 0 ix(1B)
    const wire = new Uint8Array(1 + 64 + 3 + 1 + 64 + 32 + 1);
    wire[0] = 1; // 1 signature
    const msgOffset = 65;
    wire[msgOffset] = 1; // numRequiredSignatures
    wire[msgOffset + 1] = 0;
    wire[msgOffset + 2] = 1;
    wire[msgOffset + 3] = 2; // 2 account keys
    wire.set(pub, msgOffset + 4);
    wire.set(mintBytes, msgOffset + 4 + 32);
    wire.set(oldBh, msgOffset + 4 + 64);
    wire[msgOffset + 4 + 96] = 0; // 0 instructions

    const decoded = decodeLegacyTransaction(wire);
    expect(decoded.feePayer).toBe(payer);
    expect(inspectSandboxSolanaTx(decoded, { payer, mint })).toEqual([]);
    expect(inspectSandboxSolanaTx(decoded, { payer: "Other", mint }).length).toBeGreaterThan(0);

    const refreshed = withRecentBlockhash(decoded, newBh);
    const signed = attachSignature(refreshed, payer, (msg) => ed25519.sign(msg, secret));
    const sig = signed.slice(1, 65);
    const msg = signed.slice(65);
    expect(ed25519.verify(sig, msg, pub)).toBe(true);
  });

  it("derives canonical Devnet USDC ATA and builds/partially-signs a 2-instruction Kora sponsored tx", () => {
    const gaianDepositAta = deriveAssociatedTokenAddress(
      "AYwJ2JCteMY2FxSJXjFpkCSxTvff1wzHgFrT1iDJpi8W",
      "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
    );
    expect(gaianDepositAta).toBe("EjeWcXkCrpkC7gqVFUE3mW9oD6kPkCmFbtPhkQdni3Dh");

    const userSecret = ed25519.utils.randomSecretKey();
    const userPub = ed25519.getPublicKey(userSecret);
    const userAddr = base58Encode(userPub);
    const koraFeePayer = "CyTi1U4TQt8MddAt54cez6rTJKZWvfjXNLvd3dVeveBz";
    const bh = base58Encode(new Uint8Array(32).fill(9));
    const userAta = deriveAssociatedTokenAddress(
      userAddr,
      "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
    );
    const koraAta = deriveAssociatedTokenAddress(
      koraFeePayer,
      "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
    );

    const wire = buildLegacySplTransfersTx({
      feePayer: koraFeePayer,
      owner: userAddr,
      recentBlockhash: bh,
      transfers: [
        { sourceAta: userAta, destinationAta: gaianDepositAta, owner: userAddr, amountBaseUnits: 1_654_634n },
        { sourceAta: userAta, destinationAta: koraAta, owner: userAddr, amountBaseUnits: 1_400n },
      ],
    });
    const decoded = decodeLegacyTransaction(wire);
    expect(decoded.numRequiredSignatures).toBe(2);
    expect(decoded.feePayer).toBe(koraFeePayer);
    expect(decoded.accountKeys[1]).toBe(userAddr);
    expect(inspectSandboxSolanaTx(decoded, { payer: userAddr, feePayer: koraFeePayer })).toEqual([]);

    const partiallySigned = attachSignature(wire, userAddr, (m) => ed25519.sign(m, userSecret));
    // Slot 0 (feePayer) stays all zeros; slot 1 (user) verifies cleanly
    expect(partiallySigned.slice(1, 65).every((b) => b === 0)).toBe(true);
    const userSig = partiallySigned.slice(65, 129);
    const message = partiallySigned.slice(129);
    expect(ed25519.verify(userSig, message, userPub)).toBe(true);
  });
});
