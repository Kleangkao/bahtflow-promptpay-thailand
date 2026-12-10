import { NextResponse } from "next/server";
import {
  GAIAN_SANDBOX_ROUTES,
  isGaianSandboxConfigured,
} from "@/lib/providers/gaian-sandbox";
import { KoraSolanaSponsor } from "@/lib/gas-sponsor/candide-kora";
import { accessCodeRequired } from "@/lib/sandbox-guard";

const koraSponsor = new KoraSolanaSponsor();

export async function GET() {
  const gaianConfigured = isGaianSandboxConfigured();
  const faucetAvailable = Boolean(
    gaianConfigured && process.env.CDP_API_KEY_ID && process.env.CDP_API_KEY_SECRET
  );

  return NextResponse.json({
    productionEnabled: false,
    defaultMode: "SIMULATED",
    gasSponsors: [koraSponsor.info],
    providers: [
      {
        id: "simulated-thb-rail",
        mode: "SIMULATED",
        displayName: "Simulated Demo (No Real Funds)",
        available: true,
        isTestnet: false,
        isSimulated: true,
      },
      {
        id: "gaian-sandbox-thb",
        mode: "GAIAN_SANDBOX_TESTNET",
        displayName: "Gaian Sandbox (Testnet Only)",
        available: gaianConfigured,
        isTestnet: true,
        isSimulated: false,
        requiresAccessCode: gaianConfigured ? accessCodeRequired() : false,
        faucetAvailable,
        routes: GAIAN_SANDBOX_ROUTES,
        unavailableReason: gaianConfigured
          ? null
          : "Server-side Gaian sandbox API credentials are not configured in this deployment.",
      },
    ],
  });
}
