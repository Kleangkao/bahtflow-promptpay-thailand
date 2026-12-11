import type { Metadata } from "next";
import { DirectionDExperience } from "@/components/landing/DirectionDExperience";
import { LandingPreviewBar } from "@/components/landing/LandingShared";

export const metadata: Metadata = {
  title: "BahtFlow — Direction D · Immersive Creative Web Experience",
  description:
    "Crypto in, Thai Baht out. An interactive 3D & WebGL product experience for Thai PromptPay payments powered by CoinGecko, Solana, DFlow, and Candide Kora.",
};

export default function LandingDirectionD() {
  return (
    <>
      <LandingPreviewBar active="d" />
      <DirectionDExperience />
    </>
  );
}
