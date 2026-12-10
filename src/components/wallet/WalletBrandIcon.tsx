"use client";

import { Wallet } from "lucide-react";

interface WalletBrandIconProps {
  provider: string;
  label?: string;
  iconUrl?: string | null;
  size?: "xs" | "sm" | "md";
}

function resolveOfficialLocalAsset(provider: string, label?: string): string | null {
  const slug = provider.toLowerCase();
  const name = (label ?? "").toLowerCase();

  if (slug === "coinbase-cdp") return "/wallets/coinbase-embedded.svg";
  if (slug.includes("phantom") || name.includes("phantom")) return "/wallets/phantom.svg";
  if (slug.includes("solflare") || name.includes("solflare")) return "/wallets/solflare.svg";
  if (slug.includes("backpack") || name.includes("backpack")) return "/wallets/backpack.png";
  if (slug.includes("seeker") || name.includes("seeker")) return "/wallets/seeker.svg";
  if (slug.includes("mobile-wallet") || name.includes("mobile wallet")) return "/wallets/mwa.svg";
  if (slug.includes("coinbase") || name.includes("coinbase")) return "/wallets/coinbase.svg";
  if (slug === "base" || name === "base" || name.startsWith("base ")) return "/wallets/base.svg";
  return null;
}

/**
 * Renders official Wallet Standard icon metadata or verified local brand assets
 * from `/public/wallets/` with consistent optical sizing, padding, and radius.
 */
export function WalletBrandIcon({
  provider,
  label,
  iconUrl,
  size = "md",
}: WalletBrandIconProps) {
  const slug = provider.toLowerCase();
  const resolvedSrc =
    slug === "coinbase-cdp"
      ? "/wallets/coinbase-embedded.svg"
      : iconUrl || resolveOfficialLocalAsset(provider, label);

  const boxClass =
    size === "xs"
      ? "h-5 w-5 rounded-[6px] p-0.5"
      : size === "sm"
        ? "h-8 w-8 rounded-[10px] p-1.5"
        : "h-9 w-9 rounded-[12px] p-1.5";

  const imgRadius = size === "xs" ? "rounded-[4px]" : "rounded-[6px]";

  if (resolvedSrc) {
    return (
      <span
        className={`flex ${boxClass} shrink-0 items-center justify-center overflow-hidden border border-black/8 bg-white`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolvedSrc}
          alt=""
          className={`h-full w-full ${imgRadius} object-contain`}
        />
      </span>
    );
  }

  return (
    <span
      className={`flex ${boxClass} shrink-0 items-center justify-center border border-black/8 bg-[#FAF9F2] text-[#111111]`}
      aria-hidden="true"
    >
      <Wallet className={size === "xs" ? "h-3 w-3 stroke-[1.75]" : "h-4 w-4 stroke-[1.75]"} />
    </span>
  );
}
