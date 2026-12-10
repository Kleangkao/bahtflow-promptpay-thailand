import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { BahtFlowDatabase } from "@/lib/db/sqlite-store";
import { base58Encode } from "@/lib/solana-wire";
import { GET as ordersGet, POST as ordersPost } from "@/app/api/orders/route";
import { assertNoConcurrentInFlightOrder } from "@/lib/providers/gaian-production";
import { prepareDirectMainnetUsdcTransfer } from "@/lib/gas-sponsor/candide-kora";

describe("Concept D2 Wallet Ownership Challenge & KYC Recovery Regression", () => {
  it("preserves existing Gaian KYC user ID across session persistence and wallet linking", () => {
    const db = new BahtFlowDatabase(":memory:");
    const sessionId = "sess_regression_1";
    const user = db.resolveOrCreateUserForSession(sessionId);

    db.setGaianProdUserId(user.id, "gaian-user-approved-123");
    const linked = db.linkAccountToSession({
      sessionId,
      walletAddress: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      authProvider: "phantom-verified",
    });

    expect(linked.gaianProdUserId).toBe("gaian-user-approved-123");
    expect(linked.walletAddress).toBe("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");

    const reloaded = db.resolveOrCreateUserForSession(sessionId);
    expect(reloaded.gaianProdUserId).toBe("gaian-user-approved-123");
    expect(reloaded.walletAddress).toBe("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
    db.close();
  });

  it("issues nested challenge object and verifies Ed25519 signature via /api/orders", async () => {
    process.env.SANDBOX_SESSION_SECRET =
      process.env.SANDBOX_SESSION_SECRET || "test-session-secret-for-vitest-only";
    const priv = ed25519.utils.randomSecretKey();
    const pub = ed25519.getPublicKey(priv);
    const walletAddress = base58Encode(pub);

    const chReq = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        action: "challenge",
        walletAddress,
      }),
    });
    const chRes = await ordersPost(chReq);
    expect(chRes.status).toBe(200);
    const cookie = chRes.headers.get("set-cookie");
    expect(cookie).toBeTruthy();

    const chJson = (await chRes.json()) as {
      challenge?: {
        walletAddress: string;
        message: string;
        challengeToken: string;
        expiresAt: number;
      };
    };
    expect(chJson.challenge?.walletAddress).toBe(walletAddress);
    expect(typeof chJson.challenge?.message).toBe("string");
    expect(typeof chJson.challenge?.challengeToken).toBe("string");
    expect(typeof chJson.challenge?.expiresAt).toBe("number");

    const sig = ed25519.sign(new TextEncoder().encode(chJson.challenge!.message), priv);
    const linkReq = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        Cookie: cookie!.split(";")[0],
      },
      body: JSON.stringify({
        action: "linkAccount",
        walletAddress,
        authProvider: "phantom",
        externalSignature: Buffer.from(sig).toString("base64"),
        challengeMessage: chJson.challenge!.message,
        challengeToken: chJson.challenge!.challengeToken,
        challengeExpiresAt: chJson.challenge!.expiresAt,
      }),
    });
    const linkRes = await ordersPost(linkReq);
    expect(linkRes.status).toBe(200);
    const linkJson = (await linkRes.json()) as {
      user?: { walletAddress?: string; authProvider?: string };
    };
    expect(linkJson.user?.walletAddress).toBe(walletAddress);
    expect(linkJson.user?.authProvider).toBe("external-ed25519-verified");
  });

  it("ensures ConceptD2 reads nested challenge, gaianUserId, and guards CDP auto-link overwrite", () => {
    const d2Source = fs.readFileSync(
      path.join(process.cwd(), "src/components/concepts/ConceptD2.tsx"),
      "utf8"
    );
    expect(d2Source).toContain("cData.challenge?.message");
    expect(d2Source).toContain("cData.challenge?.challengeToken");
    expect(d2Source).toContain("d.gaianUserId");
    expect(d2Source).toContain("hasExternalSessionOrActive");
    expect(d2Source).not.toContain("d.gaianProdUserId");
  });

  it("allows an existing SUBMITTING order to complete its own prepare/submit while blocking concurrent orders and permitting new orders after settlement", () => {
    const existing = [
      {
        orderId: "ord_existing_1",
        providerOrderId: "48433b2a-8610-47e4-997f-e5c2565e35c9",
        status: "SUBMITTING",
      },
    ];

    // New quote or placeOrder must still be blocked while SUBMITTING
    expect(() => assertNoConcurrentInFlightOrder(existing)).toThrow(
      /active payment in progress/i
    );

    // Completing the SAME SUBMITTING providerOrderId is allowed
    expect(() =>
      assertNoConcurrentInFlightOrder(existing, "48433b2a-8610-47e4-997f-e5c2565e35c9")
    ).not.toThrow();

    // A mismatched orderId must remain blocked
    expect(() =>
      assertNoConcurrentInFlightOrder(existing, "00000000-0000-4000-8000-000000000000")
    ).toThrow(/active payment in progress/i);

    // Once settled, sequential payments are allowed
    expect(() =>
      assertNoConcurrentInFlightOrder([
        { orderId: "ord_settled_1", providerOrderId: "48433b2a-8610-47e4-997f-e5c2565e35c9", status: "MERCHANT_SETTLED" },
      ])
    ).not.toThrow();
  });

  it("preserves verified external wallet when background coinbase-cdp linkAccount arrives on same session", async () => {
    process.env.SANDBOX_SESSION_SECRET =
      process.env.SANDBOX_SESSION_SECRET || "test-session-secret-for-vitest-only";
    const priv = ed25519.utils.randomSecretKey();
    const pub = ed25519.getPublicKey(priv);
    const phantomAddress = base58Encode(pub);

    // 1. Verify Phantom wallet via challenge + Ed25519 signature
    const chRes = await ordersPost(
      new Request("http://localhost:3000/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "localhost:3000",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ action: "challenge", walletAddress: phantomAddress }),
      })
    );
    expect(chRes.status).toBe(200);
    const sessionCookie = chRes.headers.get("set-cookie")!.split(";")[0];
    const chJson = (await chRes.json()) as {
      challenge: { message: string; challengeToken: string; expiresAt: number };
    };
    const sig = ed25519.sign(new TextEncoder().encode(chJson.challenge.message), priv);

    const linkPhantomRes = await ordersPost(
      new Request("http://localhost:3000/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "localhost:3000",
          Origin: "http://localhost:3000",
          Cookie: sessionCookie,
        },
        body: JSON.stringify({
          action: "linkAccount",
          walletAddress: phantomAddress,
          authProvider: "phantom",
          externalSignature: Buffer.from(sig).toString("base64"),
          challengeMessage: chJson.challenge.message,
          challengeToken: chJson.challenge.challengeToken,
          challengeExpiresAt: chJson.challenge.expiresAt,
        }),
      })
    );
    expect(linkPhantomRes.status).toBe(200);

    // 2. Simulate background Coinbase CDP auto-link without explicitSwitch
    const bgCdpRes = await ordersPost(
      new Request("http://localhost:3000/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "localhost:3000",
          Origin: "http://localhost:3000",
          Cookie: sessionCookie,
        },
        body: JSON.stringify({
          action: "linkAccount",
          walletAddress: "6eFxgYafG4s1cX6UfPGqbtRfnsWh9GKhB4ER28zsWDLK",
          authProvider: "coinbase-cdp",
        }),
      })
    );
    expect(bgCdpRes.status).toBe(200);
    const bgJson = (await bgCdpRes.json()) as {
      preservedExternalWallet?: boolean;
      user?: { walletAddress?: string; authProvider?: string };
    };
    expect(bgJson.preservedExternalWallet).toBe(true);
    expect(bgJson.user?.walletAddress).toBe(phantomAddress);
    expect(bgJson.user?.authProvider).toBe("external-ed25519-verified");

    // 3. Reload session via GET /api/orders?env=production -> Phantom must still be active
    const reloadRes = await ordersGet(
      new Request("http://localhost:3000/api/orders?env=production", {
        headers: { Host: "localhost:3000", Cookie: sessionCookie },
      })
    );
    expect(reloadRes.status).toBe(200);
    const reloadJson = (await reloadRes.json()) as {
      user?: { walletAddress?: string; authProvider?: string };
    };
    expect(reloadJson.user?.walletAddress).toBe(phantomAddress);
    expect(reloadJson.user?.authProvider).toBe("external-ed25519-verified");
  });

  it("constructs a valid unsigned Direct SOL USDC transfer up to the wallet signing boundary (no broadcast)", async () => {
    const prepared = await prepareDirectMainnetUsdcTransfer({
      userAddress: "JCVsKd4TMg1fvEs7rjf5YgLYbJfNC8Dwb4x1PchFkGM7",
      depositAddress: "9qAbEcqmwJb3ENzVuBieituQEGvTMCYZhNUoFgr1XLAx",
      amountBaseUnits: "1839082",
    });
    expect(prepared.gasMethod).toBe("direct-sol");
    expect(prepared.feePayerAddress).toBe("JCVsKd4TMg1fvEs7rjf5YgLYbJfNC8Dwb4x1PchFkGM7");
    expect(prepared.depositAtaExists).toBe(true);
    expect(prepared.estimatedFeeLamports).toBe(5000);
    expect(prepared.unsignedTransactionBase64.length).toBeGreaterThan(100);
  });
});
