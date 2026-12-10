/**
 * Provider-agnostic WalletAdapter interface for BahtFlow.
 *
 * Keeps Concept D2 and future UIs decoupled from any single wallet vendor
 * (Wallet Standard extensions, Solana Mobile / Seeker Connect, Coinbase CDP Embedded, etc.).
 */

export type WalletProviderId =
  | "devnet-local"
  | "phantom"
  | "solflare"
  | "coinbase-cdp"
  | (string & {});

export interface WalletCapabilities {
  signTransaction: boolean;
  signMessage: boolean;
  supportsLegacyTx: boolean;
  supportsVersionedTx: boolean;
}

export interface WalletProviderMeta {
  id: WalletProviderId;
  displayName: string;
  kind: "embedded" | "external";
  available: boolean;
  /** Official Wallet Standard data-URI icon or verified asset identifier. */
  iconUrl?: string;
  /** True when the wallet can return a partially-signed tx for Candide Kora 0-SOL. */
  supportsKoraPartialSign: boolean;
  supportsKeyExport: boolean;
  capabilities?: WalletCapabilities;
  mobileDeepLink?: string;
  unavailableReason?: string;
}

export interface WalletAdapter {
  readonly meta: WalletProviderMeta;
  connect(): Promise<string>;
  disconnect(): Promise<void>;
  getAddress(): string | null;
  /**
   * Signs an unsigned/partially-built legacy or versioned Solana transaction (base64)
   * without broadcasting, returning the signed base64 transaction.
   */
  signTransaction(unsignedTxBase64: string, expectedFeePayer: string): Promise<string>;
  /** Arbitrary message signing for cryptographic Ed25519 wallet ownership proof. */
  signMessage?(message: string): Promise<string>;
  /** Optional key export for user-controlled recovery. */
  exportSecret?(): string | null;
}
