import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import type { StandardConnectFeature, StandardDisconnectFeature } from "@wallet-standard/features";
import {
  SolanaSignMessage,
  SolanaSignTransaction,
  type SolanaSignMessageFeature,
  type SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import {
  createDefaultAuthorizationCache,
  createDefaultChainSelector,
  createDefaultWalletNotFoundHandler,
  registerMwa,
  SolanaMobileWalletAdapterWalletName,
} from "@solana-mobile/wallet-standard-mobile";
import {
  registerSeekerConnect,
  SeekerConnectWalletName,
} from "@solana-mobile/seeker-connect-wallet-standard";
import { base64ToBytes, bytesToBase64 } from "@/lib/solana-wire";
import type { WalletAdapter, WalletCapabilities, WalletProviderMeta } from "./types";

const SOLANA_MAINNET_CHAIN = "solana:mainnet";
const SEEKER_RELAY_DOMAIN = "relay.solanamobile.com";

let mobileWalletsRegistered = false;

export function isAndroidBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /android/i.test(navigator.userAgent);
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /android|iphone|ipad|ipod/i.test(navigator.userAgent);
}

/**
 * Registers Solana Mobile connection methods on the client:
 * - Seeker Connect (official Seed Vault / Seeker App Link + Nostr relay)
 * - Mobile Wallet Adapter (Android-only local `solana-wallet:` intent)
 */
export function registerSolanaMobileWallets(): void {
  if (typeof window === "undefined" || mobileWalletsRegistered) return;
  mobileWalletsRegistered = true;

  const origin = window.location.origin;

  try {
    registerSeekerConnect({
      identity: {
        name: "BahtFlow",
        uri: origin,
      },
      relayDomain: SEEKER_RELAY_DOMAIN,
      chain: SOLANA_MAINNET_CHAIN,
    });
  } catch {
    // Non-fatal if already registered or unsupported environment
  }

  if (isAndroidBrowser()) {
    try {
      registerMwa({
        appIdentity: {
          name: "BahtFlow",
          uri: origin,
        },
        chains: [SOLANA_MAINNET_CHAIN],
        chainSelector: createDefaultChainSelector(),
        authorizationCache: createDefaultAuthorizationCache(),
        onWalletNotFound: createDefaultWalletNotFoundHandler(),
      });
    } catch {
      // Non-fatal on unsupported Android WebViews
    }
  }
}

export function toWalletProviderSlug(name: string): string {
  const lower = name.trim().toLowerCase();
  if (lower.includes("phantom")) return "phantom";
  if (lower.includes("solflare")) return "solflare";
  if (lower.includes("backpack")) return "backpack";
  if (lower.includes("brave")) return "brave";
  if (lower.includes("seeker")) return "seeker-connect";
  if (lower.includes("mobile wallet adapter")) return "mobile-wallet-adapter";
  if (lower.includes("coinbase") || lower.includes("base")) return "coinbase-wallet";
  return `wallet-standard:${lower.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "solana"}`;
}

export function inspectWalletStandardCapabilities(wallet: Wallet): WalletCapabilities {
  const features = wallet.features as Record<string, unknown>;
  const signTxFeature = features[SolanaSignTransaction] as
    | SolanaSignTransactionFeature[typeof SolanaSignTransaction]
    | undefined;
  const signMsgFeature = features[SolanaSignMessage] as
    | SolanaSignMessageFeature[typeof SolanaSignMessage]
    | undefined;

  const supportedVersions = signTxFeature?.supportedTransactionVersions ?? ["legacy", 0];
  return {
    signTransaction: Boolean(signTxFeature?.signTransaction),
    signMessage: Boolean(signMsgFeature?.signMessage),
    supportsLegacyTx: supportedVersions.includes("legacy"),
    supportsVersionedTx: supportedVersions.includes(0),
  };
}

export interface DiscoveredWalletEntry {
  slug: string;
  name: string;
  iconUrl?: string;
  source: "wallet-standard" | "injected-fallback";
  isMobileAdapter: boolean;
  capabilities: WalletCapabilities;
  walletStandard?: Wallet;
  mobileDeepLink?: string;
}

function isSolanaMainnetCompatible(wallet: Wallet): boolean {
  if (!wallet.chains || wallet.chains.length === 0) return false;
  return wallet.chains.some(
    (c) => c === SOLANA_MAINNET_CHAIN || c.startsWith("solana:")
  );
}

function isExcludedInternalOrEmbeddedWallet(wallet: Wallet): boolean {
  const lower = wallet.name.toLowerCase();
  // Keep Coinbase Embedded Wallet strictly in the email onboarding flow
  if (lower.includes("embedded") || lower.includes("cdp")) return true;
  // Local MWA only works on Android; never surface on desktop/iOS
  if (wallet.name === SolanaMobileWalletAdapterWalletName && !isAndroidBrowser()) return true;
  return false;
}

/**
 * Discovers all compatible Solana wallets registered via Wallet Standard,
 * deduplicates by canonical provider slug, and falls back to legacy injected
 * Phantom/Solflare only when not already registered via Wallet Standard.
 */
export function discoverSolanaWallets(): DiscoveredWalletEntry[] {
  if (typeof window === "undefined") return [];

  const bySlug = new Map<string, DiscoveredWalletEntry>();

  try {
    const standardWallets = getWallets().get();
    for (const wallet of standardWallets) {
      if (!isSolanaMainnetCompatible(wallet)) continue;
      if (isExcludedInternalOrEmbeddedWallet(wallet)) continue;

      const features = wallet.features as Record<string, unknown>;
      if (!features["standard:connect"]) continue;

      const capabilities = inspectWalletStandardCapabilities(wallet);
      // BahtFlow's payment engine requires signTransaction (for Kora 0-SOL partial sign,
      // DFlow swaps, and direct USDC transfers) and signMessage (Ed25519 ownership proof).
      if (!capabilities.signTransaction) continue;

      const slug = toWalletProviderSlug(wallet.name);
      if (bySlug.has(slug)) continue;

      const isMobileAdapter =
        wallet.name === SeekerConnectWalletName ||
        wallet.name === SolanaMobileWalletAdapterWalletName ||
        slug === "seeker-connect" ||
        slug === "mobile-wallet-adapter";

      bySlug.set(slug, {
        slug,
        name: wallet.name === SeekerConnectWalletName ? "Seeker / Seed Vault" : wallet.name,
        iconUrl: wallet.icon,
        source: "wallet-standard",
        isMobileAdapter,
        capabilities,
        walletStandard: wallet,
      });
    }
  } catch {
    // Ignore registry errors and check injected fallbacks below
  }

  // Legacy injected fallbacks ONLY if not already discovered via Wallet Standard
  const w = window as unknown as {
    phantom?: { solana?: { isPhantom?: boolean; signTransaction?: unknown; signMessage?: unknown } };
    solflare?: { isSolflare?: boolean; signTransaction?: unknown; signMessage?: unknown };
    solana?: { isPhantom?: boolean; isSolflare?: boolean; signTransaction?: unknown; signMessage?: unknown };
  };

  const phantomInjected = w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : null);
  if (phantomInjected && !bySlug.has("phantom") && phantomInjected.signTransaction) {
    bySlug.set("phantom", {
      slug: "phantom",
      name: "Phantom",
      source: "injected-fallback",
      isMobileAdapter: false,
      capabilities: {
        signTransaction: Boolean(phantomInjected.signTransaction),
        signMessage: Boolean(phantomInjected.signMessage),
        supportsLegacyTx: true,
        supportsVersionedTx: true,
      },
    });
  }

  const solflareInjected = w.solflare ?? (w.solana?.isSolflare ? w.solana : null);
  if (solflareInjected && !bySlug.has("solflare") && solflareInjected.signTransaction) {
    bySlug.set("solflare", {
      slug: "solflare",
      name: "Solflare",
      source: "injected-fallback",
      isMobileAdapter: false,
      capabilities: {
        signTransaction: Boolean(solflareInjected.signTransaction),
        signMessage: Boolean(solflareInjected.signMessage),
        supportsLegacyTx: true,
        supportsVersionedTx: true,
      },
    });
  }

  // Sort: desktop extensions / installed wallets first, mobile adapters after (or on Android, Seeker & installed first)
  const priorityOrder = (entry: DiscoveredWalletEntry): number => {
    if (!entry.isMobileAdapter) return 0;
    if (entry.slug === "seeker-connect") return isAndroidBrowser() ? 1 : 3;
    if (entry.slug === "mobile-wallet-adapter") return 2;
    return 4;
  };

  return Array.from(bySlug.values()).sort((a, b) => {
    const pa = priorityOrder(a);
    const pb = priorityOrder(b);
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  });
}

export function subscribeWalletStandardChanges(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  try {
    const api = getWallets();
    const offRegister = api.on("register", onChange);
    const offUnregister = api.on("unregister", onChange);
    return () => {
      offRegister();
      offUnregister();
    };
  } catch {
    return () => {};
  }
}

export class WalletStandardAdapter implements WalletAdapter {
  private readonly wallet: Wallet;
  private account: WalletAccount | null = null;
  private readonly slug: string;
  private readonly displayName: string;

  constructor(entry: DiscoveredWalletEntry) {
    if (!entry.walletStandard) {
      throw new Error(`Wallet Standard instance missing for ${entry.name}`);
    }
    this.wallet = entry.walletStandard;
    this.slug = entry.slug;
    this.displayName = entry.name;
  }

  get meta(): WalletProviderMeta {
    const capabilities = inspectWalletStandardCapabilities(this.wallet);
    return {
      id: this.slug,
      displayName: this.displayName,
      kind: "external",
      available: true,
      iconUrl: this.wallet.icon,
      supportsKoraPartialSign: capabilities.signTransaction,
      supportsKeyExport: false,
      capabilities,
    };
  }

  private resolveAccount(): WalletAccount {
    if (this.account) return this.account;
    const first = this.wallet.accounts[0];
    if (!first) {
      throw new Error(`${this.displayName} is not connected. Please reconnect your wallet.`);
    }
    this.account = first;
    return first;
  }

  async connect(): Promise<string> {
    const features = this.wallet.features as StandardConnectFeature;
    const connectFeature = features["standard:connect"];
    if (!connectFeature?.connect) {
      throw new Error(`${this.displayName} does not support Wallet Standard connect.`);
    }
    const result = await connectFeature.connect();
    const first = result.accounts[0] ?? this.wallet.accounts[0];
    if (!first) {
      throw new Error(`No Solana account returned by ${this.displayName}.`);
    }
    this.account = first;
    return first.address;
  }

  async disconnect(): Promise<void> {
    const features = this.wallet.features as Partial<StandardDisconnectFeature>;
    await features["standard:disconnect"]?.disconnect?.();
    this.account = null;
  }

  getAddress(): string | null {
    return this.account?.address ?? this.wallet.accounts[0]?.address ?? null;
  }

  async signTransaction(unsignedTxBase64: string): Promise<string> {
    const features = this.wallet.features as Partial<SolanaSignTransactionFeature>;
    const signFeature = features[SolanaSignTransaction];
    if (!signFeature?.signTransaction) {
      throw new Error(
        `${this.displayName} does not support solana:signTransaction (required for Kora 0-SOL sponsorship and DFlow swaps).`
      );
    }
    const account = this.resolveAccount();
    const raw = base64ToBytes(unsignedTxBase64);
    const outputs = await signFeature.signTransaction({
      account,
      transaction: raw,
      chain: SOLANA_MAINNET_CHAIN,
    });
    const signed = outputs[0]?.signedTransaction;
    if (!signed) {
      throw new Error(`${this.displayName} did not return a signed transaction.`);
    }
    return bytesToBase64(signed);
  }

  async signMessage(message: string): Promise<string> {
    const features = this.wallet.features as Partial<SolanaSignMessageFeature>;
    const msgFeature = features[SolanaSignMessage];
    if (!msgFeature?.signMessage) {
      throw new Error(`${this.displayName} does not support solana:signMessage for ownership verification.`);
    }
    const account = this.resolveAccount();
    const bytes = new TextEncoder().encode(message);
    const outputs = await msgFeature.signMessage({
      account,
      message: bytes,
    });
    const sig = outputs[0]?.signature;
    if (!sig) {
      throw new Error(`${this.displayName} did not return a message signature.`);
    }
    return bytesToBase64(sig);
  }
}
