"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  CDPReactProvider,
  AuthButton,
  SignInModal,
  SignInModalTrigger,
  type Theme,
} from "@coinbase/cdp-react";
import {
  useEvmAddress,
  useGetAccessToken,
  useIsSignedIn,
  useSignOut,
  useSignSolanaTransaction,
  useSolanaAddress,
} from "@coinbase/cdp-hooks";

interface BahtFlowCdpContextValue {
  cdpConfigured: boolean;
  isSignedIn: boolean;
  cdpSolanaAddress: string | null;
  cdpEvmAddress: string | null;
  getAccessToken: () => Promise<string | null>;
  signOut: () => Promise<void>;
  signSolanaTxBase64: (txBase64: string) => Promise<string>;
}

const DEFAULT_CTX: BahtFlowCdpContextValue = {
  cdpConfigured: false,
  isSignedIn: false,
  cdpSolanaAddress: null,
  cdpEvmAddress: null,
  getAccessToken: async () => null,
  signOut: async () => {},
  signSolanaTxBase64: async () => {
    throw new Error(
      "Coinbase CDP Embedded Wallet is not configured yet. Set NEXT_PUBLIC_CDP_PROJECT_ID in .env.local."
    );
  },
};

const BahtFlowCdpContext = createContext<BahtFlowCdpContextValue>(DEFAULT_CTX);

function CdpInnerBridge({ children }: { children: ReactNode }) {
  const { isSignedIn } = useIsSignedIn();
  const { solanaAddress } = useSolanaAddress();
  const { evmAddress } = useEvmAddress();
  const { getAccessToken } = useGetAccessToken();
  const { signOut } = useSignOut();
  const { signSolanaTransaction } = useSignSolanaTransaction();

  const value: BahtFlowCdpContextValue = {
    cdpConfigured: true,
    isSignedIn,
    cdpSolanaAddress: solanaAddress ? String(solanaAddress) : null,
    cdpEvmAddress: evmAddress ? String(evmAddress) : null,
    getAccessToken,
    signOut,
    signSolanaTxBase64: async (txBase64: string) => {
      if (!solanaAddress) {
        throw new Error("Sign in to Coinbase Embedded Wallet first.");
      }
      const res = await signSolanaTransaction({
        solanaAccount: solanaAddress,
        transaction: txBase64,
      });
      return res.signedTransaction;
    },
  };

  return <BahtFlowCdpContext.Provider value={value}>{children}</BahtFlowCdpContext.Provider>;
}

const BAHTFLOW_CDP_THEME: Partial<Theme> = {
  "colors-bg-primary": "#FFDD00",
  "colors-fg-onPrimary": "#111111",
  "colors-cta-primary-bg-default": "#FFDD00",
  "colors-cta-primary-bg-hover": "#F5D200",
  "colors-cta-primary-bg-pressed": "#E6C500",
  "colors-cta-primary-text-default": "#111111",
  "colors-cta-primary-text-hover": "#111111",
  "colors-line-primary": "#111111",
  "colors-bg-default": "#FAF9F2",
  "colors-fg-default": "#111111",
  "borderRadius-cta": "9999px",
  "borderRadius-modal": "28px",
};

export function BahtFlowCdpProvider({ children }: { children: ReactNode }) {
  const projectId = process.env.NEXT_PUBLIC_CDP_PROJECT_ID?.trim();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!projectId || !mounted) {
    return (
      <BahtFlowCdpContext.Provider value={DEFAULT_CTX}>{children}</BahtFlowCdpContext.Provider>
    );
  }

  return (
    <CDPReactProvider
      config={{
        projectId,
        appName: "BahtFlow",
        ethereum: { createOnLogin: "eoa" },
        solana: { createOnLogin: true },
      }}
      theme={BAHTFLOW_CDP_THEME}
    >
      <CdpInnerBridge>{children}</CdpInnerBridge>
    </CDPReactProvider>
  );
}

export function useBahtFlowCdp(): BahtFlowCdpContextValue {
  return useContext(BahtFlowCdpContext);
}

export function CdpEmbeddedAuthButton() {
  const { cdpConfigured } = useBahtFlowCdp();
  if (!cdpConfigured) return null;
  return <AuthButton />;
}

export function CdpEmailTrigger({
  children,
  onSuccess,
}: {
  children: ReactNode;
  onSuccess?: () => void;
}) {
  const { cdpConfigured } = useBahtFlowCdp();
  if (!cdpConfigured) return null;
  return (
    <SignInModal onSuccess={onSuccess}>
      <SignInModalTrigger>{children}</SignInModalTrigger>
    </SignInModal>
  );
}
