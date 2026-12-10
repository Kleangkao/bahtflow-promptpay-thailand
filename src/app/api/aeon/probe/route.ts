import { NextResponse } from "next/server";
import { probeAeonX402Unsigned } from "@/lib/providers/aeon-x402";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      qrCode?: string;
      amount?: string;
      email?: string;
      network?: "BASE" | "BSC" | "X";
      token?: "USDC" | "USDT" | "USDG";
      environment?: "sandbox" | "prod_unsigned";
    };

    if (!body.qrCode || typeof body.qrCode !== "string") {
      return NextResponse.json({ error: "qrCode is required" }, { status: 400 });
    }

    const result = await probeAeonX402Unsigned({
      qrCode: body.qrCode,
      amount: body.amount,
      email: body.email || "probe@example.com",
      network: body.network || "BASE",
      token: body.token || "USDC",
      environment: body.environment || "prod_unsigned",
    });

    return NextResponse.json({
      unsignedOnly: true,
      warning: "Unsigned x402 probe only. No wallet signature or real payment was submitted.",
      result,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Probe failed" },
      { status: 500 }
    );
  }
}
