/**
 * Direct EVM Settlement Module for Base (USDC) & BNB Smart Chain (USDT).
 *
 * Verified live against Gaian Production (`routeId: 5`):
 *   - Base (chainId 8453): USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (6 decimals)
 *   - BSC (chainId 56):   USDT `0x55d398326f99059fF775485246999027B3197955` (18 decimals)
 *
 * Execution remains gated behind `EVM_DIRECT_PAYMENTS_ENABLED === "true"` until
 * end-to-end EVM deposit confirmation and Gaian webhook reconciliation are verified.
 */

import { EVM_CHAINS } from "@/lib/wallet/evm-adapters";

export type DirectEvmSettlementChain = "base" | "bsc";

export interface DirectEvmTokenSpec {
  chain: DirectEvmSettlementChain;
  chainId: number;
  chainName: string;
  currency: "USDC" | "USDT";
  contractAddress: string;
  decimals: number;
  nativeGasSymbol: "ETH" | "BNB";
  minRecommendedNativeGas: number;
  requiredConfirmations: number;
  rpcUrl: string;
}

export const DIRECT_EVM_SPECS: Record<DirectEvmSettlementChain, DirectEvmTokenSpec> = {
  base: {
    chain: "base",
    chainId: EVM_CHAINS.base.chainId,
    chainName: EVM_CHAINS.base.name,
    currency: "USDC",
    contractAddress: EVM_CHAINS.base.usdcAddress,
    decimals: EVM_CHAINS.base.usdcDecimals,
    nativeGasSymbol: "ETH",
    minRecommendedNativeGas: 0.00005,
    requiredConfirmations: 2,
    rpcUrl: EVM_CHAINS.base.rpcUrl,
  },
  bsc: {
    chain: "bsc",
    chainId: EVM_CHAINS.bsc.chainId,
    chainName: EVM_CHAINS.bsc.name,
    currency: "USDT",
    contractAddress: EVM_CHAINS.bsc.usdtAddress,
    decimals: EVM_CHAINS.bsc.usdtDecimals,
    nativeGasSymbol: "BNB",
    minRecommendedNativeGas: 0.0002,
    requiredConfirmations: 3,
    rpcUrl: EVM_CHAINS.bsc.rpcUrl,
  },
};

export function isEvmDirectExecutionEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.EVM_DIRECT_PAYMENTS_ENABLED === "true";
}

export function isEvmDirectAuthorizedForUser(
  user: { id: string; email?: string | null; authProvider?: string | null; walletAddress?: string | null },
  env: Record<string, string | undefined> = process.env
): boolean {
  if (isEvmDirectExecutionEnabled(env)) return true;

  // 1. Server-assigned persistent user ID allowlist
  const allowedIds = (env.EVM_FOUNDER_ALLOWLIST_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedIds.includes(user.id)) return true;

  // 2. Server-verified wallet address allowlist
  if (user.walletAddress) {
    const allowedWallets = (env.EVM_FOUNDER_ALLOWLIST_WALLETS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      (user.authProvider === "coinbase-cdp-verified" ||
        user.authProvider === "external-ed25519-verified") &&
      allowedWallets.includes(user.walletAddress)
    ) {
      return true;
    }
  }

  // 3. Email allowlist strictly restricted to Coinbase-CDP-verified sessions (never unverified client emails)
  const cleanEmail = user.email?.trim().toLowerCase();
  if (cleanEmail && user.authProvider === "coinbase-cdp-verified") {
    const allowedEmails = (env.EVM_FOUNDER_ALLOWLIST_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowedEmails.includes(cleanEmail)) return true;
  }
  return false;
}

const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export interface EvmReceiptVerificationResult {
  confirmed: boolean;
  pendingConfirmations?: boolean;
  confirmations: number;
  requiredConfirmations: number;
  actualTransferredBaseUnits: bigint;
  fromAddress: string;
  toAddress: string;
}

export function verifyEvmReceiptLogs(params: {
  chain: DirectEvmSettlementChain;
  receipt: {
    status?: string;
    blockNumber?: string;
    from?: string;
    logs?: Array<{
      address?: string;
      topics?: string[];
      data?: string;
    }>;
  };
  currentBlockNumber: bigint;
  expectedFromAddress: string;
  expectedDepositAddress: string;
  expectedMinAmountUi: number;
}): EvmReceiptVerificationResult {
  const spec = DIRECT_EVM_SPECS[params.chain];
  if (params.receipt.status !== "0x1") {
    throw new Error(`EVM transaction on ${spec.chainName} reverted or failed (status=${params.receipt.status ?? "unknown"}).`);
  }

  const txBlock = params.receipt.blockNumber ? BigInt(params.receipt.blockNumber) : 0n;
  const confirmations =
    txBlock > 0n && params.currentBlockNumber >= txBlock
      ? Number(params.currentBlockNumber - txBlock + 1n)
      : 0;

  const expectedMinBaseUnits = decimalAmountToBaseUnits(params.expectedMinAmountUi, spec.decimals);
  const expectedContract = spec.contractAddress.toLowerCase();
  const expectedToTopic = `0x${params.expectedDepositAddress.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
  const expectedFromLower = params.expectedFromAddress.toLowerCase();

  let matchedAmount = 0n;
  let matchedFrom = "";
  let matchedTo = "";

  for (const log of params.receipt.logs ?? []) {
    if (log.address?.toLowerCase() !== expectedContract) continue;
    const topics = log.topics ?? [];
    if (topics.length < 3 || topics[0]?.toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;

    const logFrom = `0x${topics[1].slice(-40).toLowerCase()}`;
    const logTo = topics[2].toLowerCase();
    if (logTo !== expectedToTopic) continue;
    if (logFrom !== expectedFromLower && params.receipt.from?.toLowerCase() !== expectedFromLower) {
      continue;
    }

    const val = log.data && log.data !== "0x" ? BigInt(log.data) : 0n;
    matchedAmount += val;
    matchedFrom = logFrom;
    matchedTo = params.expectedDepositAddress.toLowerCase();
  }

  if (matchedAmount < expectedMinBaseUnits) {
    throw new Error(
      `Verified ${spec.currency} Transfer log amount (${matchedAmount.toString()}) is below expected settlement amount (${expectedMinBaseUnits.toString()}).`
    );
  }

  const enoughConfs = confirmations >= spec.requiredConfirmations;
  return {
    confirmed: enoughConfs,
    pendingConfirmations: !enoughConfs,
    confirmations,
    requiredConfirmations: spec.requiredConfirmations,
    actualTransferredBaseUnits: matchedAmount,
    fromAddress: matchedFrom,
    toAddress: matchedTo,
  };
}

export async function verifyOnChainEvmTransfer(params: {
  chain: DirectEvmSettlementChain;
  txHash: string;
  expectedFromAddress: string;
  expectedDepositAddress: string;
  expectedMinAmountUi: number;
}): Promise<EvmReceiptVerificationResult> {
  const spec = DIRECT_EVM_SPECS[params.chain];
  const rpc = async <T>(method: string, rpcParams: unknown[]): Promise<T | null> => {
    const res = await fetch(spec.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: rpcParams }),
      cache: "no-store",
    });
    const json = (await res.json()) as { result?: T };
    return json.result ?? null;
  };

  const [receipt, blockHex] = await Promise.all([
    rpc<{
      status?: string;
      blockNumber?: string;
      from?: string;
      logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    }>("eth_getTransactionReceipt", [params.txHash]),
    rpc<string>("eth_blockNumber", []),
  ]);

  if (!receipt || !receipt.blockNumber) {
    return {
      confirmed: false,
      pendingConfirmations: true,
      confirmations: 0,
      requiredConfirmations: spec.requiredConfirmations,
      actualTransferredBaseUnits: 0n,
      fromAddress: params.expectedFromAddress,
      toAddress: params.expectedDepositAddress,
    };
  }

  const currentBlock = blockHex ? BigInt(blockHex) : BigInt(receipt.blockNumber);
  return verifyEvmReceiptLogs({
    chain: params.chain,
    receipt,
    currentBlockNumber: currentBlock,
    expectedFromAddress: params.expectedFromAddress,
    expectedDepositAddress: params.expectedDepositAddress,
    expectedMinAmountUi: params.expectedMinAmountUi,
  });
}

export function decimalAmountToBaseUnits(amountUi: number, decimals: number): bigint {
  if (!Number.isFinite(amountUi) || amountUi <= 0) {
    throw new Error("Settlement amount must be positive.");
  }
  const fixed = amountUi.toFixed(Math.min(decimals, 8));
  const [whole, frac = ""] = fixed.split(".");
  const paddedFrac = frac.padEnd(decimals, "0").slice(0, decimals);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(paddedFrac || "0");
}

export function encodeErc20TransferCalldata(
  recipientAddress: string,
  amountBaseUnits: bigint
): string {
  if (!/^0x[a-fA-F0-9]{40}$/.test(recipientAddress)) {
    throw new Error("Invalid EVM deposit address.");
  }
  if (amountBaseUnits <= 0n) {
    throw new Error("Transfer amount must be positive.");
  }
  const cleanRecipient = recipientAddress.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const amountHex = amountBaseUnits.toString(16).padStart(64, "0");
  // ERC-20 transfer(address,uint256) selector = 0xa9059cbb
  return `0xa9059cbb${cleanRecipient}${amountHex}`;
}

export async function estimateDirectEvmTransferGas(params: {
  chain: DirectEvmSettlementChain;
  fromAddress: string;
  depositAddress: string;
  amountUi: number;
}): Promise<{
  chain: DirectEvmSettlementChain;
  chainId: number;
  gasLimit: bigint;
  gasPriceWei: bigint;
  estimatedNativeFee: number;
  calldata: string;
  rpcReachable: boolean;
}> {
  const spec = DIRECT_EVM_SPECS[params.chain];
  const baseUnits = decimalAmountToBaseUnits(params.amountUi, spec.decimals);
  const calldata = encodeErc20TransferCalldata(params.depositAddress, baseUnits);

  const rpc = async (method: string, rpcParams: unknown[]) => {
    const res = await fetch(spec.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: rpcParams }),
      cache: "no-store",
    });
    return (await res.json()) as { result?: string; error?: { message?: string } };
  };

  try {
    const [gasPriceRes, gasEstRes] = await Promise.all([
      rpc("eth_gasPrice", []),
      rpc("eth_estimateGas", [
        {
          from: params.fromAddress,
          to: spec.contractAddress,
          data: calldata,
        },
      ]),
    ]);

    const gasPriceWei = gasPriceRes.result ? BigInt(gasPriceRes.result) : 1_000_000_000n;
    const gasLimit = gasEstRes.result ? BigInt(gasEstRes.result) : 65_000n;
    const feeWei = gasLimit * gasPriceWei;
    return {
      chain: params.chain,
      chainId: spec.chainId,
      gasLimit,
      gasPriceWei,
      estimatedNativeFee: Number(feeWei) / 1e18,
      calldata,
      rpcReachable: Boolean(gasPriceRes.result),
    };
  } catch {
    return {
      chain: params.chain,
      chainId: spec.chainId,
      gasLimit: 65_000n,
      gasPriceWei: 1_000_000_000n,
      estimatedNativeFee: 0.000065,
      calldata,
      rpcReachable: false,
    };
  }
}
