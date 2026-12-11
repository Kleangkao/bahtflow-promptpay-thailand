import type { Metadata } from "next";
import { DirectionAView } from "@/components/landing/DirectionAView";

export const metadata: Metadata = {
  title: "BahtFlow — Crypto in, Thai Baht out",
  description:
    "Spend the crypto you already hold through Thai PromptPay QRs, with live CoinGecko valuations, Smart Funding, DFlow, and Candide Kora 0-SOL gas.",
};

export default function HomePage() {
  return <DirectionAView />;
}
