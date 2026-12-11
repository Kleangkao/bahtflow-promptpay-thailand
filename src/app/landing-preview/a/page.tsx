import type { Metadata } from "next";
import { DirectionAView } from "@/components/landing/DirectionAView";
import { LandingPreviewBar } from "@/components/landing/LandingShared";

export const metadata: Metadata = {
  title: "BahtFlow — Direction A · Everyday Thailand",
  description:
    "Crypto in, Thai Baht out. Spend your crypto through everyday Thai PromptPay QRs.",
};

export default function LandingDirectionA() {
  return (
    <>
      <LandingPreviewBar active="a" />
      <DirectionAView />
    </>
  );
}
