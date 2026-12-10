import { NextResponse } from "next/server";
import { type ImmutablePaymentRecord } from "@/lib/activity-store";
import { getBahtFlowStore } from "@/lib/db/store";
import {
  GuardError,
  checkSameOrigin,
  isSolanaAddress,
  newSession,
  readJsonBody,
  readSession,
} from "@/lib/sandbox-guard";

const SOLANA_DEVNET_RPC = "https://api.devnet.solana.com";
const SOLANA_DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

function attachCookie(res: NextResponse, cookie: string | null): NextResponse {
  if (cookie) res.headers.append("Set-Cookie", cookie);
  return res;
}

export async function GET(request: Request) {
  let sid = readSession(request);
  let setCookie: string | null = null;
  if (!sid) {
    const created = newSession();
    sid = created.sid;
    setCookie = created.cookie;
  }
  const store = getBahtFlowStore();
  const user = await store.resolveOrCreateUserForSession(sid);
  const state = await store.getActivityState(user.id, sid);
  return attachCookie(NextResponse.json(state), setCookie);
}

let cachedSolSpot: { price: number; expiresAt: number } | null = null;
async function getSolUsdSpot(): Promise<number | null> {
  if (cachedSolSpot && cachedSolSpot.expiresAt > Date.now()) return cachedSolSpot.price;
  try {
    const r = await fetch("https://api.coinbase.com/v2/prices/SOL-USD/spot");
    const j = (await r.json()) as { data?: { amount?: string } };
    const price = Number.parseFloat(j?.data?.amount ?? "");
    if (Number.isFinite(price) && price > 0) {
      cachedSolSpot = { price, expiresAt: Date.now() + 60_000 };
      return price;
    }
  } catch {
    // ignore transient spot API failures
  }
  return cachedSolSpot?.price ?? null;
}

interface ActivityPostBody {
  action?:
    | "recordPayment"
    | "recordRealTestnetPayment"
    | "recordTopUp"
    | "recordConversion"
    | "updateAnnotations"
    | "forgetRecipient"
    | "checkDevnetDeposits";
  record?: Omit<ImmutablePaymentRecord, "id" | "createdAt" | "status" | "kind" | "isSimulated">;
  conversion?: {
    inputSymbol: string;
    inputAmountUi: number;
    outputUsdc: number;
    routeSummary: string;
    modeLabel: string;
    ref: string;
  };
  topUp?: {
    methodLabel: string;
    netUsd: number;
    feeUsd: number;
    ref: string;
  };
  txId?: string;
  nickname?: string;
  note?: string;
  remember?: boolean;
  matchKey?: string;
  walletAddress?: string;
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are blocked." }, { status: 403 });
  }

  let body: ActivityPostBody;
  try {
    body = await readJsonBody<ActivityPostBody>(request);
  } catch (err) {
    if (err instanceof GuardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  let sid = readSession(request);
  let setCookie: string | null = null;
  if (!sid) {
    const created = newSession();
    sid = created.sid;
    setCookie = created.cookie;
  }

  const store = getBahtFlowStore();
  const user = await store.resolveOrCreateUserForSession(sid);
  const state = await store.getActivityState(user.id, sid);

  switch (body.action) {
    case "recordPayment": {
      const r = body.record;
      if (!r || !r.providerRecipientName || !Number.isFinite(r.amountUsd) || r.amountUsd <= 0) {
        return NextResponse.json({ error: "Invalid payment record." }, { status: 400 });
      }
      // Prevent duplicate record with same ref
      if (state.records.some((existing) => existing.ref === r.ref)) {
        return attachCookie(NextResponse.json({ state }), setCookie);
      }
      const created: ImmutablePaymentRecord = {
        ...r,
        id: `stx-${Date.now()}`,
        createdAt: Date.now(),
        status: "Paid",
        kind: "pay",
        isSimulated: true,
        networkScope: "demo",
      };
      state.balanceUsd = Math.max(0, Number((state.balanceUsd - r.amountUsd).toFixed(2)));
      state.records = [created, ...state.records];
      await store.saveActivityState(user.id, state, sid);
      return attachCookie(NextResponse.json({ state, createdId: created.id }), setCookie);
    }

    case "recordRealTestnetPayment": {
      const r = body.record;
      if (!r || !r.providerRecipientName || !Number.isFinite(r.amountUsd) || r.amountUsd <= 0) {
        return NextResponse.json({ error: "Invalid testnet payment record." }, { status: 400 });
      }
      if (state.records.some((existing) => existing.ref === r.ref)) {
        return attachCookie(NextResponse.json({ state }), setCookie);
      }
      const created: ImmutablePaymentRecord = {
        ...r,
        id: r.networkScope === "mainnet" ? `prod-${Date.now()}` : `sbx-${Date.now()}`,
        createdAt: Date.now(),
        status: "Paid",
        kind: "pay",
        isSimulated: false,
        networkScope: r.networkScope === "mainnet" ? "mainnet" : "devnet",
      };
      // Real testnet payments spend on-chain Devnet USDC, NOT simulated USD balance
      state.records = [created, ...state.records];
      await store.saveActivityState(user.id, state, sid);
      return attachCookie(NextResponse.json({ state, createdId: created.id }), setCookie);
    }

    case "recordTopUp": {
      const t = body.topUp;
      if (!t || !Number.isFinite(t.netUsd) || t.netUsd <= 0) {
        return NextResponse.json({ error: "Invalid top-up amount." }, { status: 400 });
      }
      const created: ImmutablePaymentRecord = {
        id: `stx-${Date.now()}`,
        emoji: t.methodLabel.includes("Bank") ? "🏦" : "💳",
        providerRecipientName: t.methodLabel,
        identifierLabel: "Simulated Top-Up",
        matchKey: null,
        rememberEligible: false,
        amountThb: Number((t.netUsd * 33.85).toFixed(2)),
        feeUsd: t.feeUsd,
        amountUsd: t.netUsd,
        time: `Today, ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`,
        createdAt: Date.now(),
        status: "Added",
        ref: t.ref,
        kind: "topup",
        isSimulated: true,
      };
      state.balanceUsd = Number((state.balanceUsd + t.netUsd).toFixed(2));
      state.records = [created, ...state.records];
      await store.saveActivityState(user.id, state, sid);
      return attachCookie(NextResponse.json({ state }), setCookie);
    }

    case "updateAnnotations": {
      if (!body.txId) {
        return NextResponse.json({ error: "txId is required." }, { status: 400 });
      }
      const target = state.records.find((r) => r.id === body.txId);
      if (!target) {
        return NextResponse.json(
          { error: "Transaction not found in your session." },
          { status: 404 }
        );
      }

      const cleanNote = typeof body.note === "string" ? body.note.trim().slice(0, 140) : "";
      const cleanNick = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 60) : "";

      if (cleanNote) state.annotations.notesByTxId[target.id] = cleanNote;
      else delete state.annotations.notesByTxId[target.id];

      if (target.rememberEligible && target.matchKey && body.remember && cleanNick) {
        state.annotations.rememberedRules[target.matchKey] = {
          nickname: cleanNick,
          expectedOfficialName: target.providerRecipientName,
          maskedIdentifier: target.identifierLabel,
          updatedAt: Date.now(),
        };
        delete state.annotations.nicknamesByTxId[target.id];
      } else {
        if (cleanNick) state.annotations.nicknamesByTxId[target.id] = cleanNick;
        else delete state.annotations.nicknamesByTxId[target.id];

        if (target.matchKey && !body.remember) {
          delete state.annotations.rememberedRules[target.matchKey];
        }
      }

      await store.saveActivityState(user.id, state, sid);
      return attachCookie(NextResponse.json({ state }), setCookie);
    }

    case "forgetRecipient": {
      if (!body.matchKey || !state.annotations.rememberedRules[body.matchKey]) {
        return NextResponse.json({ error: "Saved recipient rule not found." }, { status: 404 });
      }
      delete state.annotations.rememberedRules[body.matchKey];
      await store.saveActivityState(user.id, state, sid);
      return attachCookie(NextResponse.json({ state }), setCookie);
    }

    case "checkDevnetDeposits": {
      if (!isSolanaAddress(body.walletAddress)) {
        return NextResponse.json({ error: "Valid Solana address is required." }, { status: 400 });
      }
      const rpcRes = await fetch(SOLANA_DEVNET_RPC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getTokenAccountsByOwner",
          params: [
            body.walletAddress,
            { mint: SOLANA_DEVNET_USDC_MINT },
            { encoding: "jsonParsed", commitment: "confirmed" },
          ],
        }),
      }).then((r) => r.json());

      const tokenAccs: Array<{ pubkey: string; account: { data: { parsed: { info: { tokenAmount: { uiAmount: number | null } } } } } }> =
        rpcRes?.result?.value ?? [];
      const spendableDevnetUsdc = tokenAccs.reduce(
        (sum, a) => sum + Number(a.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0),
        0
      );

      // Inspect recent signatures on the Devnet USDC ATA (if initialized) for confirmed incoming transfers
      let newlyCreditedCount = 0;
      let ignoredUnsupportedCount = 0;
      const ataPubkey = tokenAccs[0]?.pubkey;

      if (ataPubkey) {
        const sigsRes = await fetch(SOLANA_DEVNET_RPC, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getSignaturesForAddress",
            params: [ataPubkey, { limit: 5 }],
          }),
        }).then((r) => r.json());

        const sigs: Array<{ signature: string; err: unknown }> = sigsRes?.result ?? [];
        for (const s of sigs) {
          if (s.err || state.creditedTxSigs.includes(s.signature)) continue;
          const txRes = await fetch(SOLANA_DEVNET_RPC, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "getTransaction",
              params: [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
            }),
          }).then((r) => r.json());

          const meta = txRes?.result?.meta;
          if (!meta || meta.err) continue;

          const pre = (meta.preTokenBalances ?? []).find(
            (b: { owner?: string; mint?: string }) =>
              b.owner === body.walletAddress && b.mint === SOLANA_DEVNET_USDC_MINT
          );
          const post = (meta.postTokenBalances ?? []).find(
            (b: { owner?: string; mint?: string }) =>
              b.owner === body.walletAddress && b.mint === SOLANA_DEVNET_USDC_MINT
          );

          const preAmt = Number(pre?.uiTokenAmount?.uiAmount ?? 0);
          const postAmt = Number(post?.uiTokenAmount?.uiAmount ?? 0);
          const delta = Number((postAmt - preAmt).toFixed(6));

          if (delta > 0) {
            state.creditedTxSigs.push(s.signature);
            state.records = [
              {
                id: `dep-${s.signature.slice(0, 10)}`,
                emoji: "📥",
                providerRecipientName: "Solana Devnet USDC Deposit",
                identifierLabel: `Tx ••••${s.signature.slice(-6)}`,
                matchKey: null,
                rememberEligible: false,
                amountThb: Number((delta * 33.85).toFixed(2)),
                feeUsd: 0,
                amountUsd: delta,
                time: `Today, ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`,
                createdAt: Date.now(),
                status: "Deposited",
                ref: `DEP-${s.signature.slice(0, 4).toUpperCase()}`,
                kind: "deposit",
                isSimulated: false,
                onChainTxSig: s.signature,
              },
              ...state.records,
            ];
            newlyCreditedCount += 1;
          }
        }
      }

      // Check SOL balance separately (portfolio estimate only — NOT spendable USDC)
      const solRes = await fetch(SOLANA_DEVNET_RPC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getBalance",
          params: [body.walletAddress, { commitment: "confirmed" }],
        }),
      }).then((r) => r.json());
      const devnetSol = Number(solRes?.result?.value ?? 0) / 1e9;
      const solUsdPrice = await getSolUsdSpot();
      if (devnetSol > 0) ignoredUnsupportedCount += 0; // SOL is tracked separately as non-spendable

      await store.saveActivityState(user.id, state, sid);
      return attachCookie(
        NextResponse.json({
          state,
          spendableDevnetUsdc,
          devnetSol,
          solUsdPrice,
          newlyCreditedCount,
          ignoredUnsupportedCount,
        }),
        setCookie
      );
    }

    case "recordConversion": {
      const c = body.conversion;
      if (!c || !Number.isFinite(c.outputUsdc) || c.outputUsdc <= 0) {
        return NextResponse.json({ error: "Invalid conversion record." }, { status: 400 });
      }
      if (state.records.some((existing) => existing.ref === c.ref)) {
        return attachCookie(NextResponse.json({ state }), setCookie);
      }
      const created: ImmutablePaymentRecord = {
        id: `stx-${Date.now()}`,
        emoji: "🧪",
        providerRecipientName: `Simulated ${c.modeLabel}: ${c.inputAmountUi.toFixed(4)} ${c.inputSymbol} → ~${c.outputUsdc.toFixed(2)} USDC`,
        identifierLabel: `Mainnet Dry-Run · ${c.routeSummary} · Balance unchanged`,
        matchKey: null,
        rememberEligible: false,
        rememberIneligibleReason: "Simulated conversion quotes do not have a PromptPay recipient.",
        amountThb: 0,
        feeUsd: 0,
        amountUsd: 0,
        time: `Today, ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`,
        createdAt: Date.now(),
        status: "Simulated",
        ref: c.ref,
        kind: "convert",
        isSimulated: true,
        networkScope: "mainnet-sim",
      };
      state.records = [created, ...state.records];
      await store.saveActivityState(user.id, state, sid);
      return attachCookie(NextResponse.json({ state, createdId: created.id }), setCookie);
    }

    default:
      return NextResponse.json({ error: "Unsupported activity action." }, { status: 400 });
  }
}
