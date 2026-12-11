import fs from "fs";
import path from "path";
import { hashMatchValue, type RememberedRecipientRule } from "./recipient-identity";

export interface ImmutablePaymentRecord {
  id: string;
  emoji: string;
  providerRecipientName: string;
  identifierLabel: string;
  matchKey: string | null;
  rememberEligible: boolean;
  rememberIneligibleReason?: string;
  amountThb: number;
  feeUsd: number;
  amountUsd: number;
  time: string;
  createdAt: number;
  status: "Paid" | "Added" | "Deposited" | "Simulated";
  ref: string;
  kind: "pay" | "topup" | "deposit" | "convert";
  isSimulated: boolean;
  networkScope?: "devnet" | "mainnet-sim" | "demo" | "mainnet";
  networkFeeUsdc?: number;
  networkFeeLabel?: string;
  gasMethodLabel?: string;
  onChainTxSig?: string;
  walletAddress?: string;
  rawQr?: string;
}

export interface PrivateAnnotations {
  notesByTxId: Record<string, string>;
  nicknamesByTxId: Record<string, string>;
  rememberedRules: Record<string, RememberedRecipientRule>;
}

export interface SessionActivityState {
  balanceUsd: number;
  records: ImmutablePaymentRecord[];
  annotations: PrivateAnnotations;
  creditedTxSigs: string[];
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "smart-activity.json");

function tag29StallMatchKey(): string {
  return `tag29:NATIONAL_OR_TAX_ID:${hashMatchValue("0105561012345")}`;
}

function createDefaultSessionState(): SessionActivityState {
  const now = Date.now();
  const matchKey = tag29StallMatchKey();
  return {
    balanceUsd: 94.5,
    creditedTxSigs: [],
    records: [
      {
        id: "stx-1",
        emoji: "🥭",
        providerRecipientName: "SOMCHAI JAIDEE",
        identifierLabel: "PromptPay ID · ••••2345",
        matchKey,
        rememberEligible: true,
        amountThb: 120,
        feeUsd: 0.05,
        amountUsd: 3.6,
        time: "Today, 12:18 PM",
        createdAt: now - 3600_000,
        status: "Paid",
        ref: "BF-8F2A",
        kind: "pay",
        isSimulated: true,
      },
      {
        id: "stx-2",
        emoji: "☕",
        providerRecipientName: "SUKHUMVIT ROASTERS CO., LTD.",
        identifierLabel: "Biller ID · ••••0102",
        matchKey: null,
        rememberEligible: false,
        rememberIneligibleReason:
          "Tag 30 biller IDs and references can be shared across shops or accounts, so nicknames apply to this payment only.",
        amountThb: 85,
        feeUsd: 0.04,
        amountUsd: 2.55,
        time: "Today, 10:42 AM",
        createdAt: now - 7200_000,
        status: "Paid",
        ref: "BF-4C19",
        kind: "pay",
        isSimulated: true,
      },
      {
        id: "stx-3",
        emoji: "🏪",
        providerRecipientName: "KRUNGTHAI MERCHANT AGGREGATOR",
        identifierLabel: "Biller ID · ••••0101",
        matchKey: null,
        rememberEligible: false,
        rememberIneligibleReason:
          "Tag 30 biller IDs and references can be shared across shops or accounts, so nicknames apply to this payment only.",
        amountThb: 245.5,
        feeUsd: 0.11,
        amountUsd: 7.36,
        time: "Yesterday",
        createdAt: now - 86400_000,
        status: "Paid",
        ref: "BF-9E03",
        kind: "pay",
        isSimulated: true,
      },
      {
        id: "stx-4",
        emoji: "💳",
        providerRecipientName: "Apple Pay / Debit Card",
        identifierLabel: "Simulated Top-Up",
        matchKey: null,
        rememberEligible: false,
        amountThb: 1692.5,
        feeUsd: 1.22,
        amountUsd: 50,
        time: "2d ago",
        createdAt: now - 172800_000,
        status: "Added",
        ref: "TOP-1A04",
        kind: "topup",
        isSimulated: true,
      },
    ],
    annotations: {
      notesByTxId: {
        "stx-1": "Mango sticky rice",
      },
      nicknamesByTxId: {
        "stx-3": "Night Market Fruit Stall",
      },
      rememberedRules: {
        [matchKey]: {
          nickname: "Silom Fruit Stall",
          expectedOfficialName: "SOMCHAI JAIDEE",
          maskedIdentifier: "••••2345",
          updatedAt: now - 3600_000,
        },
      },
    },
  };
}

function readAllSessions(): Record<string, SessionActivityState> {
  try {
    if (!fs.existsSync(DATA_FILE)) return {};
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as Record<string, SessionActivityState>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllSessionsAtomic(data: Record<string, SessionActivityState>): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmp, DATA_FILE);
  } catch {
    // Serverless read-only FS fallback
  }
}

const globalForStore = globalThis as unknown as {
  __bfActivityMemCache?: Map<string, SessionActivityState>;
};
const memCache =
  globalForStore.__bfActivityMemCache ??
  (globalForStore.__bfActivityMemCache = new Map<string, SessionActivityState>());

export function createEmptyProductionActivityState(): SessionActivityState {
  return {
    balanceUsd: 0,
    creditedTxSigs: [],
    records: [],
    annotations: {
      notesByTxId: {},
      nicknamesByTxId: {},
      rememberedRules: {},
    },
  };
}

export function resetActivityCacheForTest(): void {
  memCache.clear();
}

export function getSessionActivity(sid: string): SessionActivityState {
  const cached = memCache.get(sid);
  if (cached) return cached;
  const all = readAllSessions();
  const state = all[sid] ?? createDefaultSessionState();
  memCache.set(sid, state);
  if (!all[sid]) {
    all[sid] = state;
    writeAllSessionsAtomic(all);
  }
  return state;
}

export function saveSessionActivity(sid: string, state: SessionActivityState): void {
  memCache.set(sid, state);
  const all = readAllSessions();
  all[sid] = state;
  writeAllSessionsAtomic(all);
}
