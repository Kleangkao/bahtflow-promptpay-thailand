/**
 * Dynamic EVM Wallet Discovery (EIP-6963 + EIP-1193).
 *
 * Strictly separates `0x...` EVM accounts from `base58` Solana accounts.
 * Never hardcodes an exhaustive brand list — discovers whatever compatible
 * EIP-6963 providers are installed in the user's browser.
 */

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface DiscoveredEvmWallet {
  id: string;
  rdns: string;
  name: string;
  icon: string | null;
  provider: Eip1193Provider;
}

export const EVM_CHAINS = {
  base: {
    chainId: 8453,
    chainHex: "0x2105",
    name: "Base",
    nativeSymbol: "ETH",
    usdcAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdcDecimals: 6,
    rpcUrl: "https://mainnet.base.org",
    gaianDirectSupported: true,
    gaianSettlementCurrency: "USDC" as const,
  },
  bsc: {
    chainId: 56,
    chainHex: "0x38",
    name: "BNB Chain",
    nativeSymbol: "BNB",
    usdtAddress: "0x55d398326f99059fF775485246999027B3197955",
    usdtDecimals: 18,
    rpcUrl: "https://bsc-dataseed.binance.org",
    gaianDirectSupported: true,
    gaianSettlementCurrency: "USDT" as const,
  },
  ethereum: {
    chainId: 1,
    chainHex: "0x1",
    name: "Ethereum",
    nativeSymbol: "ETH",
    usdcAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    usdcDecimals: 6,
    rpcUrl: "https://eth.llamarpc.com",
    gaianDirectSupported: false,
    gaianSettlementCurrency: null,
  },
  arbitrum: {
    chainId: 42161,
    chainHex: "0xa4b1",
    name: "Arbitrum",
    nativeSymbol: "ETH",
    usdcAddress: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    usdcDecimals: 6,
    rpcUrl: "https://arb1.arbitrum.io/rpc",
    gaianDirectSupported: false,
    gaianSettlementCurrency: null,
  },
  polygon: {
    chainId: 137,
    chainHex: "0x89",
    name: "Polygon",
    nativeSymbol: "POL",
    usdcAddress: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    usdcDecimals: 6,
    rpcUrl: "https://polygon-rpc.com",
    gaianDirectSupported: false,
    gaianSettlementCurrency: null,
  },
} as const;

export type SupportedEvmChainKey = keyof typeof EVM_CHAINS;

interface Eip6963AnnounceEvent extends Event {
  detail?: {
    info?: {
      uuid?: string;
      name?: string;
      icon?: string;
      rdns?: string;
    };
    provider?: Eip1193Provider;
  };
}

export function discoverEvmWallets(timeoutMs = 200): Promise<DiscoveredEvmWallet[]> {
  if (typeof window === "undefined") return Promise.resolve([]);

  return new Promise((resolve) => {
    const found = new Map<string, DiscoveredEvmWallet>();

    const onAnnounce = (event: Event) => {
      const detail = (event as Eip6963AnnounceEvent).detail;
      if (!detail?.provider || !detail.info?.name) return;
      const rdns = detail.info.rdns || detail.info.uuid || detail.info.name.toLowerCase();
      if (!found.has(rdns)) {
        found.set(rdns, {
          id: `evm:${rdns}`,
          rdns,
          name: detail.info.name,
          icon: detail.info.icon ?? null,
          provider: detail.provider,
        });
      }
    };

    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));

    setTimeout(() => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      // Fallback to legacy window.ethereum only if no EIP-6963 providers announced
      const legacy = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
      if (found.size === 0 && legacy && typeof legacy.request === "function") {
        found.set("injected-ethereum", {
          id: "evm:injected-ethereum",
          rdns: "injected-ethereum",
          name: "Browser EVM Wallet",
          icon: null,
          provider: legacy,
        });
      }
      resolve(Array.from(found.values()));
    }, timeoutMs);
  });
}

export async function connectEvmWallet(wallet: DiscoveredEvmWallet): Promise<{
  address: string;
  chainId: number;
}> {
  const accounts = (await wallet.provider.request({
    method: "eth_requestAccounts",
  })) as string[];
  const address = accounts?.[0];
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
    throw new Error(`No valid EVM address returned by ${wallet.name}.`);
  }
  const hexChain = (await wallet.provider.request({ method: "eth_chainId" })) as string;
  const chainId = Number.parseInt(hexChain || "0x1", 16) || 1;
  return { address, chainId };
}

export async function signEvmPersonalMessage(
  wallet: DiscoveredEvmWallet,
  address: string,
  message: string
): Promise<string> {
  const hexMsg =
    "0x" +
    Array.from(new TextEncoder().encode(message))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  const sig = (await wallet.provider.request({
    method: "personal_sign",
    params: [hexMsg, address],
  })) as string;
  return sig;
}

export async function switchEvmChain(
  wallet: DiscoveredEvmWallet,
  chainKey: SupportedEvmChainKey
): Promise<void> {
  const target = EVM_CHAINS[chainKey];
  try {
    await wallet.provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: target.chainHex }],
    });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await wallet.provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: target.chainHex,
            chainName: target.name,
            nativeCurrency: {
              name: target.nativeSymbol,
              symbol: target.nativeSymbol,
              decimals: 18,
            },
            rpcUrls: [target.rpcUrl],
          },
        ],
      });
      return;
    }
    throw err;
  }
}
