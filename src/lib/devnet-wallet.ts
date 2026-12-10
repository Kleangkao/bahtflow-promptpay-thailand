import { ed25519 } from "@noble/curves/ed25519.js";
import {
  attachSignature,
  base58Decode,
  base58Encode,
  base64ToBytes,
  bytesToBase64,
  decodeLegacyTransaction,
  inspectSandboxSolanaTx,
  withRecentBlockhash,
} from "./solana-wire";

export const SOLANA_DEVNET_RPC = "https://api.devnet.solana.com";
export const SOLANA_DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const STORAGE_KEY = "bahtflow_devnet_wallet_v1";

export interface LocalDevnetWallet {
  address: string;
  secretKeyBase58: string;
}

export function createFreshDevnetWallet(): LocalDevnetWallet {
  const secret = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(secret);
  const wallet: LocalDevnetWallet = {
    address: base58Encode(pub),
    secretKeyBase58: base58Encode(secret),
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(wallet));
    } catch {
      // ignore storage errors
    }
  }
  return wallet;
}

export function loadOrCreateDevnetWallet(): LocalDevnetWallet {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<LocalDevnetWallet>;
        if (parsed.address && parsed.secretKeyBase58) {
          return { address: parsed.address, secretKeyBase58: parsed.secretKeyBase58 };
        }
      }
    } catch {
      // fall through and regenerate
    }
  }
  return createFreshDevnetWallet();
}

async function devnetRpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(SOLANA_DEVNET_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: T; error?: { message?: string } };
  if (json.error) {
    throw new Error(json.error.message || `Solana Devnet RPC error (${method})`);
  }
  return json.result as T;
}

export async function fetchDevnetBalances(
  address: string
): Promise<{ sol: number; usdc: number }> {
  const [solRes, tokenRes] = await Promise.all([
    devnetRpc<{ value: number }>("getBalance", [address, { commitment: "confirmed" }]),
    devnetRpc<{
      value: Array<{
        account: {
          data: { parsed: { info: { tokenAmount: { uiAmount: number | null } } } };
        };
      }>;
    }>("getTokenAccountsByOwner", [
      address,
      { mint: SOLANA_DEVNET_USDC_MINT },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]),
  ]);

  const sol = Number(solRes?.value ?? 0) / 1e9;
  const usdc = (tokenRes?.value ?? []).reduce(
    (sum, item) => sum + Number(item.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0),
    0
  );
  return { sol, usdc };
}

/**
 * Inspects a provider-encoded Solana Devnet transaction, refreshes its blockhash
 * on Devnet, signs it with the browser-local Devnet test wallet, and broadcasts it.
 */
export async function signAndBroadcastDevnetTx(params: {
  encodedTransactionBase64: string;
  wallet: LocalDevnetWallet;
  expectedDepositAddress?: string;
}): Promise<string> {
  const raw = base64ToBytes(params.encodedTransactionBase64);
  const decoded = decodeLegacyTransaction(raw);
  const problems = inspectSandboxSolanaTx(decoded, {
    payer: params.wallet.address,
    mint: SOLANA_DEVNET_USDC_MINT,
  });
  if (problems.length > 0) {
    throw new Error(`Refused to sign transaction: ${problems.join(" ")}`);
  }

  const bh = await devnetRpc<{ value: { blockhash: string } }>("getLatestBlockhash", [
    { commitment: "confirmed" },
  ]);
  const freshWire = withRecentBlockhash(decoded, bh.value.blockhash);
  const secret = base58Decode(params.wallet.secretKeyBase58);
  const signedWire = attachSignature(freshWire, params.wallet.address, (msg) =>
    ed25519.sign(msg, secret)
  );

  const signature = await devnetRpc<string>("sendTransaction", [
    bytesToBase64(signedWire),
    { encoding: "base64", preflightCommitment: "confirmed" },
  ]);
  return signature;
}

/**
 * Partially signs a managed-sponsor (Kora) Solana Devnet transaction using the
 * browser-local 0-SOL test wallet. Leaves slot 0 (Candide feePayer) unsigned so
 * the managed sponsor co-signs and broadcasts.
 */
export function partialSignSponsoredDevnetTx(params: {
  unsignedTransactionBase64: string;
  wallet: LocalDevnetWallet;
  expectedFeePayer: string;
}): string {
  const raw = base64ToBytes(params.unsignedTransactionBase64);
  const decoded = decodeLegacyTransaction(raw);
  const problems = inspectSandboxSolanaTx(decoded, {
    payer: params.wallet.address,
    feePayer: params.expectedFeePayer,
  });
  if (problems.length > 0) {
    throw new Error(`Refused to partially sign sponsored tx: ${problems.join(" ")}`);
  }
  const secret = base58Decode(params.wallet.secretKeyBase58);
  const partiallySigned = attachSignature(raw, params.wallet.address, (msg) =>
    ed25519.sign(msg, secret)
  );
  return bytesToBase64(partiallySigned);
}
