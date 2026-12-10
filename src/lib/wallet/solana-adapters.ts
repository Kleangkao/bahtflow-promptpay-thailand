import { PublicKey, SystemProgram, Transaction, VersionedTransaction } from "@solana/web3.js";
import {
  createFreshDevnetWallet,
  loadOrCreateDevnetWallet,
  partialSignSponsoredDevnetTx,
  type LocalDevnetWallet,
} from "@/lib/devnet-wallet";
import { base64ToBytes, bytesToBase64 } from "@/lib/solana-wire";
import type { WalletAdapter, WalletProviderMeta } from "./types";

interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toString: () => string };
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  disconnect?: () => Promise<void>;
  signTransaction?: (tx: Transaction | VersionedTransaction) => Promise<{ serialize: () => Uint8Array }>;
  signMessage?: (message: Uint8Array, display?: string) => Promise<{ signature: Uint8Array } | Uint8Array>;
}

function getInjectedProvider(kind: "phantom" | "solflare"): InjectedSolanaProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    solana?: InjectedSolanaProvider;
  };
  if (kind === "phantom") {
    return w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : null);
  }
  return w.solflare ?? (w.solana?.isSolflare ? w.solana : null);
}

export class LocalDevnetWalletAdapter implements WalletAdapter {
  private wallet: LocalDevnetWallet | null = null;

  readonly meta: WalletProviderMeta = {
    id: "devnet-local",
    displayName: "Built-in Devnet Wallet",
    kind: "embedded",
    available: true,
    supportsKoraPartialSign: true,
    supportsKeyExport: true,
  };

  async connect(): Promise<string> {
    this.wallet = loadOrCreateDevnetWallet();
    return this.wallet.address;
  }

  async disconnect(): Promise<void> {
    this.wallet = null;
  }

  getAddress(): string | null {
    return this.wallet?.address ?? null;
  }

  resetWallet(): string {
    this.wallet = createFreshDevnetWallet();
    return this.wallet.address;
  }

  async signTransaction(unsignedTxBase64: string, expectedFeePayer: string): Promise<string> {
    const w = this.wallet ?? loadOrCreateDevnetWallet();
    this.wallet = w;
    return partialSignSponsoredDevnetTx({
      unsignedTransactionBase64: unsignedTxBase64,
      wallet: w,
      expectedFeePayer,
    });
  }

  exportSecret(): string | null {
    const w = this.wallet ?? loadOrCreateDevnetWallet();
    return w.secretKeyBase58;
  }
}

export class ExternalSolanaWalletAdapter implements WalletAdapter {
  private address: string | null = null;
  private readonly kind: "phantom" | "solflare";

  constructor(kind: "phantom" | "solflare") {
    this.kind = kind;
  }

  get meta(): WalletProviderMeta {
    const injected = getInjectedProvider(this.kind);
    const currentUrl =
      typeof window !== "undefined" ? encodeURIComponent(window.location.href) : "";
    const deepLink =
      this.kind === "phantom"
        ? `https://phantom.app/ul/v1/browse/${currentUrl}`
        : `https://solflare.com/ul/v1/browse/${currentUrl}`;

    return {
      id: this.kind,
      displayName: this.kind === "phantom" ? "Phantom" : "Solflare",
      kind: "external",
      available: Boolean(injected),
      supportsKoraPartialSign: Boolean(injected?.signTransaction),
      supportsKeyExport: false,
      mobileDeepLink: deepLink,
      unavailableReason: injected
        ? undefined
        : "Not detected in this browser. On mobile, open inside the wallet's in-app browser.",
    };
  }

  async connect(): Promise<string> {
    const p = getInjectedProvider(this.kind);
    if (!p) {
      throw new Error(
        `${this.meta.displayName} extension not found. On mobile, open this URL inside ${this.meta.displayName}'s in-app browser.`
      );
    }
    const res = await p.connect();
    this.address = res.publicKey.toString();
    return this.address;
  }

  async disconnect(): Promise<void> {
    const p = getInjectedProvider(this.kind);
    await p?.disconnect?.();
    this.address = null;
  }

  getAddress(): string | null {
    return this.address;
  }

  async signTransaction(unsignedTxBase64: string): Promise<string> {
    const p = getInjectedProvider(this.kind);
    if (!p?.signTransaction) {
      throw new Error(
        `${this.meta.displayName} does not expose signTransaction in this browser (required for 0-SOL Kora sponsorship and DFlow swaps).`
      );
    }
    const raw = base64ToBytes(unsignedTxBase64);
    let txObj: Transaction | VersionedTransaction;
    try {
      txObj = Transaction.from(raw);
    } catch {
      txObj = VersionedTransaction.deserialize(raw);
    }
    const signed = await p.signTransaction(txObj);
    return bytesToBase64(signed.serialize());
  }

  async signMessage(message: string): Promise<string> {
    const p = getInjectedProvider(this.kind);
    if (!p?.signMessage) {
      throw new Error(`${this.meta.displayName} does not support signMessage in this browser.`);
    }
    const bytes = new TextEncoder().encode(message);
    const res = await p.signMessage(bytes, "utf8");
    const sigBytes = res instanceof Uint8Array ? res : res.signature;
    return bytesToBase64(sigBytes);
  }
}

/**
 * Builds an unsigned 0-lamport self-transfer legacy transaction for safe
 * wallet-signing verification without broadcasting or spending funds.
 */
export function buildDryRunSignTestTxBase64(address: string, recentBlockhash: string): string {
  const pubkey = new PublicKey(address);
  const tx = new Transaction({
    feePayer: pubkey,
    recentBlockhash,
  }).add(
    SystemProgram.transfer({
      fromPubkey: pubkey,
      toPubkey: pubkey,
      lamports: 0,
    })
  );
  return bytesToBase64(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
}

export class CdpEmbeddedWalletAdapter implements WalletAdapter {
  private readonly address: string;
  private readonly signFn: (txBase64: string) => Promise<string>;
  private readonly disconnectFn?: () => Promise<void>;

  constructor(params: {
    address: string;
    signTransactionBase64: (txBase64: string) => Promise<string>;
    disconnect?: () => Promise<void>;
  }) {
    this.address = params.address;
    this.signFn = params.signTransactionBase64;
    this.disconnectFn = params.disconnect;
  }

  readonly meta: WalletProviderMeta = {
    id: "coinbase-cdp",
    displayName: "Coinbase Embedded Wallet",
    kind: "embedded",
    available: true,
    supportsKoraPartialSign: true,
    supportsKeyExport: false,
  };

  async connect(): Promise<string> {
    return this.address;
  }

  async disconnect(): Promise<void> {
    await this.disconnectFn?.();
  }

  getAddress(): string | null {
    return this.address;
  }

  async signTransaction(unsignedTxBase64: string): Promise<string> {
    return this.signFn(unsignedTxBase64);
  }
}

export const CDP_EMBEDDED_META: WalletProviderMeta = {
  id: "coinbase-cdp",
  displayName: "Coinbase Embedded Wallet",
  kind: "embedded",
  available: Boolean(process.env.NEXT_PUBLIC_CDP_PROJECT_ID),
  supportsKoraPartialSign: true,
  supportsKeyExport: false,
  unavailableReason: process.env.NEXT_PUBLIC_CDP_PROJECT_ID
    ? undefined
    : "Set NEXT_PUBLIC_CDP_PROJECT_ID in .env.local and enable Embedded Wallets in CDP Portal.",
};
