/**
 * Provider-agnostic, chain-agnostic Gas Sponsorship abstraction for BahtFlow.
 *
 * Keeps BahtFlow decoupled from any single gasless vendor:
 *  - Solana: Candide Hosted Kora, Pimlico Hosted Kora (standard Kora JSON-RPC)
 *  - Base / EVM: Coinbase CDP Paymaster (ERC-7677), Circle Paymaster v0.8 (EIP-7702)
 */

export type ChainFamily = "solana" | "evm";
export type SponsorMode = "user-pays-stablecoin" | "app-sponsored";

export interface GasSponsorInfo {
  id: string;
  displayName: string;
  chainFamily: ChainFamily;
  chainId: number;
  testnetNetwork: string;
  mode: SponsorMode;
  available: boolean;
  externalWalletCompatible: boolean;
  description: string;
}

export interface PrepareSponsoredTransferRequest {
  chainId: number;
  userAddress: string;
  depositAddress: string;
  tokenMintOrAddress: string;
  amountBaseUnits: string;
}

export interface PreparedSponsoredTransfer {
  sponsorId: string;
  mode: SponsorMode;
  feePayerAddress: string;
  feeRecipientAddress: string;
  estimatedFeeLamports?: number;
  estimatedUserFeeUsdc: string;
  estimatedUserFeeBaseUnits: string;
  recentBlockhash: string;
  /** Base64-encoded unsigned legacy transaction awaiting user's partial signature. */
  unsignedTransactionBase64: string;
}

export interface SponsoredSubmissionResult {
  sponsorId: string;
  /** Always the L1/L2 on-chain tx signature/hash (never an ERC-4337 userOpHash). */
  onChainTxHash: string;
  feePayerAddress: string;
}

export interface GasSponsorAdapter {
  readonly info: GasSponsorInfo;
  prepareSponsoredTransfer(
    req: PrepareSponsoredTransferRequest
  ): Promise<PreparedSponsoredTransfer>;
  submitPartiallySigned(partiallySignedBase64: string): Promise<SponsoredSubmissionResult>;
}
