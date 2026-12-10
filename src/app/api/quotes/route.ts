import { NextResponse } from "next/server";
import { parseThaiPromptPayQr } from "@/lib/promptpay";
import { SimulatedPromptPayProvider } from "@/lib/providers/simulated";
import { paymentLedger } from "@/lib/safety";

const simulatedProvider = new SimulatedPromptPayProvider();

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      qrCode?: string;
      amountThb?: number;
      allowTag29Preview?: boolean;
      tokenSymbol?: "USDC" | "USDT";
    };

    if (!body.qrCode) {
      return NextResponse.json({ error: "qrCode is required." }, { status: 400 });
    }

    const parsed = parseThaiPromptPayQr(body.qrCode);
    if (!parsed.validCrc || !parsed.isThailandThb) {
      return NextResponse.json(
        { error: parsed.errors.join(" ") || "Invalid Thai PromptPay QR.", parsed },
        { status: 400 }
      );
    }

    if (parsed.paymentMechanism === "TAG_29_CREDIT_TRANSFER" && !body.allowTag29Preview) {
      return NextResponse.json(
        {
          error:
            "Tag 29 (PromptPay Credit Transfer — individual or juristic person) requires provider-specific merchant eligibility confirmation. Use a Tag 30 Bill Payment QR or enable Tag 29 preview for testing.",
          parsed,
        },
        { status: 422 }
      );
    }

    const effectiveAmount = parsed.amountThb ?? Number(body.amountThb);
    if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) {
      return NextResponse.json(
        { error: "A valid THB amount is required for static QR codes.", parsed },
        { status: 400 }
      );
    }

    const quote = await simulatedProvider.createQuote({
      parsedQr: parsed,
      amountThb: effectiveAmount,
      tokenSymbol: body.tokenSymbol ?? "USDC",
    });

    paymentLedger.saveQuote(quote);

    return NextResponse.json({ parsed, quote });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create quote" },
      { status: 400 }
    );
  }
}
