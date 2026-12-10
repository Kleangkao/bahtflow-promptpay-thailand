import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
// Use Node 24's built-in node:sqlite without adding external npm dependencies.
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (path: string) => {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      run: (...params: unknown[]) => { changes: number };
      get: (...params: unknown[]) => Record<string, unknown> | undefined;
      all: (...params: unknown[]) => Array<Record<string, unknown>>;
    };
    close: () => void;
  };
};

export type AppEnvironment = "demo" | "testnet" | "production";

export type OrderStatus =
  | "QUOTED"
  | "SUBMITTING"
  | "ONCHAIN_CONFIRMED"
  | "SETTLING"
  | "MERCHANT_SETTLED"
  | "FAILED_ONCHAIN_REFUND_NEEDED"
  | "REFUNDED"
  | "FAILED"
  | "EXPIRED";

export type RefundStatus = "NONE" | "PENDING_MANUAL" | "PENDING_AUTO" | "REFUNDED";

export interface ServerPaymentOrder {
  orderId: string;
  userId: string;
  idempotencyKey: string;
  environment: AppEnvironment;
  provider: string;
  providerOrderId: string | null;
  recipientName: string;
  maskedIdentifier: string;
  qrHash: string;
  amountThb: number;
  settlementUsdc: number;
  feeUsdc: number;
  fxRate: number;
  status: OrderStatus;
  onChainTxSig: string | null;
  refundStatus: RefundStatus;
  refundTxSig: string | null;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PersistentUser {
  id: string;
  email: string | null;
  walletAddress: string | null;
  authProvider: string | null;
  gaianProdUserId: string | null;
  createdAt: number;
  lastSeenAt: number;
}

export interface ReconciliationEvent {
  id: string;
  orderId: string;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  createdAt: number;
}

const DEFAULT_DB_FILE = path.join(process.cwd(), ".data", "bahtflow.db");

function rowToOrder(row: Record<string, unknown>): ServerPaymentOrder {
  return {
    orderId: String(row.order_id),
    userId: String(row.user_id),
    idempotencyKey: String(row.idempotency_key),
    environment: row.environment as AppEnvironment,
    provider: String(row.provider),
    providerOrderId: row.provider_order_id ? String(row.provider_order_id) : null,
    recipientName: String(row.recipient_name),
    maskedIdentifier: String(row.masked_identifier),
    qrHash: String(row.qr_hash),
    amountThb: Number(row.amount_thb),
    settlementUsdc: Number(row.settlement_usdc),
    feeUsdc: Number(row.fee_usdc),
    fxRate: Number(row.fx_rate),
    status: row.status as OrderStatus,
    onChainTxSig: row.onchain_tx_sig ? String(row.onchain_tx_sig) : null,
    refundStatus: (row.refund_status ? String(row.refund_status) : "NONE") as RefundStatus,
    refundTxSig: row.refund_tx_sig ? String(row.refund_tx_sig) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export class BahtFlowDatabase {
  private db: InstanceType<typeof DatabaseSync>;

  constructor(dbPath = DEFAULT_DB_FILE) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE,
        wallet_address TEXT,
        auth_provider TEXT,
        gaian_prod_user_id TEXT,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        session_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS payment_orders (
        order_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        environment TEXT NOT NULL CHECK (environment IN ('demo', 'testnet', 'production')),
        provider TEXT NOT NULL,
        provider_order_id TEXT,
        recipient_name TEXT NOT NULL,
        masked_identifier TEXT NOT NULL,
        qr_hash TEXT NOT NULL,
        amount_thb REAL NOT NULL,
        settlement_usdc REAL NOT NULL,
        fee_usdc REAL NOT NULL,
        fx_rate REAL NOT NULL,
        status TEXT NOT NULL,
        onchain_tx_sig TEXT,
        refund_status TEXT NOT NULL DEFAULT 'NONE',
        refund_tx_sig TEXT,
        error_message TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_orders_user_env ON payment_orders(user_id, environment, created_at DESC);

      CREATE TABLE IF NOT EXISTS reconciliation_events (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        from_status TEXT,
        to_status TEXT NOT NULL,
        note TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (order_id) REFERENCES payment_orders(order_id)
      );
    `);
    try {
      this.db.exec("ALTER TABLE users ADD COLUMN gaian_prod_user_id TEXT");
    } catch {
      // column already exists
    }
  }

  /**
   * Resolves a session ID to a persistent user account, creating an anonymous
   * user + session record if none exists yet.
   */
  resolveOrCreateUserForSession(sessionId: string): PersistentUser {
    const now = Date.now();
    const row = this.db
      .prepare(
        `SELECT u.id, u.email, u.wallet_address, u.auth_provider, u.gaian_prod_user_id, u.created_at, u.last_seen_at
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.session_id = ? AND s.expires_at > ?`
      )
      .get(sessionId, now);

    if (row) {
      this.db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(now, row.id);
      return {
        id: String(row.id),
        email: row.email ? String(row.email) : null,
        walletAddress: row.wallet_address ? String(row.wallet_address) : null,
        authProvider: row.auth_provider ? String(row.auth_provider) : null,
        gaianProdUserId: row.gaian_prod_user_id ? String(row.gaian_prod_user_id) : null,
        createdAt: Number(row.created_at),
        lastSeenAt: now,
      };
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const expiresAt = now + 30 * 24 * 60 * 60 * 1000;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `INSERT INTO users (id, email, wallet_address, auth_provider, gaian_prod_user_id, created_at, last_seen_at)
           VALUES (?, NULL, NULL, NULL, NULL, ?, ?)`
        )
        .run(userId, now, now);
      this.db
        .prepare(
          `INSERT OR REPLACE INTO auth_sessions (session_id, user_id, created_at, expires_at)
           VALUES (?, ?, ?, ?)`
        )
        .run(sessionId, userId, now, expiresAt);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return {
      id: userId,
      email: null,
      walletAddress: null,
      authProvider: null,
      gaianProdUserId: null,
      createdAt: now,
      lastSeenAt: now,
    };
  }

  setGaianProdUserId(userId: string, gaianProdUserId: string): void {
    this.db
      .prepare("UPDATE users SET gaian_prod_user_id = ?, last_seen_at = ? WHERE id = ?")
      .run(gaianProdUserId, Date.now(), userId);
  }

  /**
   * Links a verified email or wallet address to the user's persistent account.
   * If an existing user already owns that email, re-binds the current session to
   * that persistent user so orders & pending recovery follow across devices.
   */
  linkAccountToSession(params: {
    sessionId: string;
    email?: string | null;
    walletAddress?: string | null;
    authProvider?: string | null;
    rebindByVerifiedWallet?: boolean;
  }): PersistentUser {
    const current = this.resolveOrCreateUserForSession(params.sessionId);
    const now = Date.now();
    const cleanEmail = params.email?.trim().toLowerCase() || null;

    if (cleanEmail) {
      const existingByEmail = this.db
        .prepare("SELECT * FROM users WHERE email = ?")
        .get(cleanEmail);
      if (existingByEmail && String(existingByEmail.id) !== current.id) {
        const targetId = String(existingByEmail.id);
        this.db.exec("BEGIN IMMEDIATE");
        try {
          this.db
            .prepare("UPDATE auth_sessions SET user_id = ? WHERE session_id = ?")
            .run(targetId, params.sessionId);
          this.db
            .prepare(
              `UPDATE users SET wallet_address = COALESCE(?, wallet_address),
               auth_provider = COALESCE(?, auth_provider), last_seen_at = ?
               WHERE id = ?`
            )
            .run(params.walletAddress ?? null, params.authProvider ?? null, now, targetId);
          this.db.exec("COMMIT");
        } catch (err) {
          this.db.exec("ROLLBACK");
          throw err;
        }
        return {
          id: targetId,
          email: cleanEmail,
          walletAddress:
            params.walletAddress ??
            (existingByEmail.wallet_address ? String(existingByEmail.wallet_address) : null),
          authProvider:
            params.authProvider ??
            (existingByEmail.auth_provider ? String(existingByEmail.auth_provider) : null),
          gaianProdUserId: existingByEmail.gaian_prod_user_id
            ? String(existingByEmail.gaian_prod_user_id)
            : null,
          createdAt: Number(existingByEmail.created_at),
          lastSeenAt: now,
        };
      }
    }

    if (params.rebindByVerifiedWallet && params.walletAddress) {
      const existingByWallet = this.db
        .prepare("SELECT * FROM users WHERE wallet_address = ? ORDER BY last_seen_at DESC LIMIT 1")
        .get(params.walletAddress);
      if (existingByWallet && String(existingByWallet.id) !== current.id) {
        const targetId = String(existingByWallet.id);
        this.db.exec("BEGIN IMMEDIATE");
        try {
          this.db
            .prepare("UPDATE auth_sessions SET user_id = ? WHERE session_id = ?")
            .run(targetId, params.sessionId);
          this.db
            .prepare(
              `UPDATE users SET auth_provider = COALESCE(?, auth_provider),
               email = COALESCE(email, ?), last_seen_at = ?
               WHERE id = ?`
            )
            .run(params.authProvider ?? null, cleanEmail, now, targetId);
          this.db.exec("COMMIT");
        } catch (err) {
          this.db.exec("ROLLBACK");
          throw err;
        }
        return {
          id: targetId,
          email: existingByWallet.email ? String(existingByWallet.email) : cleanEmail,
          walletAddress: params.walletAddress,
          authProvider:
            params.authProvider ??
            (existingByWallet.auth_provider ? String(existingByWallet.auth_provider) : null),
          gaianProdUserId: existingByWallet.gaian_prod_user_id
            ? String(existingByWallet.gaian_prod_user_id)
            : null,
          createdAt: Number(existingByWallet.created_at),
          lastSeenAt: now,
        };
      }
    }

    this.db
      .prepare(
        `UPDATE users
         SET email = COALESCE(?, email),
             wallet_address = COALESCE(?, wallet_address),
             auth_provider = COALESCE(?, auth_provider),
             last_seen_at = ?
         WHERE id = ?`
      )
      .run(cleanEmail, params.walletAddress ?? null, params.authProvider ?? null, now, current.id);

    return {
      ...current,
      email: cleanEmail ?? current.email,
      walletAddress: params.walletAddress ?? current.walletAddress,
      authProvider: params.authProvider ?? current.authProvider,
      lastSeenAt: now,
    };
  }

  /**
   * Idempotently creates a server-side payment order.
   * Rejects duplicate idempotencyKey and returns the existing order.
   */
  createOrderIdempotent(input: {
    userId: string;
    idempotencyKey: string;
    environment: AppEnvironment;
    provider: string;
    providerOrderId?: string | null;
    recipientName: string;
    maskedIdentifier: string;
    qrHash: string;
    amountThb: number;
    settlementUsdc: number;
    feeUsdc: number;
    fxRate: number;
    status?: OrderStatus;
  }): { created: boolean; order: ServerPaymentOrder } {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.db
        .prepare("SELECT * FROM payment_orders WHERE idempotency_key = ?")
        .get(input.idempotencyKey);
      if (existing) {
        this.db.exec("COMMIT");
        return { created: false, order: rowToOrder(existing) };
      }

      const now = Date.now();
      const orderId = `ord_${crypto.randomBytes(8).toString("hex")}`;
      const status = input.status ?? "SUBMITTING";

      this.db
        .prepare(
          `INSERT INTO payment_orders (
            order_id, user_id, idempotency_key, environment, provider, provider_order_id,
            recipient_name, masked_identifier, qr_hash, amount_thb, settlement_usdc,
            fee_usdc, fx_rate, status, onchain_tx_sig, refund_status, refund_tx_sig,
            error_message, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'NONE', NULL, NULL, ?, ?)`
        )
        .run(
          orderId,
          input.userId,
          input.idempotencyKey,
          input.environment,
          input.provider,
          input.providerOrderId ?? null,
          input.recipientName,
          input.maskedIdentifier,
          input.qrHash,
          input.amountThb,
          input.settlementUsdc,
          input.feeUsdc,
          input.fxRate,
          status,
          now,
          now
        );

      this.db
        .prepare(
          `INSERT INTO reconciliation_events (id, order_id, from_status, to_status, note, created_at)
           VALUES (?, ?, NULL, ?, ?, ?)`
        )
        .run(`evt_${crypto.randomBytes(6).toString("hex")}`, orderId, status, "Order created", now);

      const createdRow = this.db
        .prepare("SELECT * FROM payment_orders WHERE order_id = ?")
        .get(orderId);
      this.db.exec("COMMIT");
      return { created: true, order: rowToOrder(createdRow!) };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  transitionOrder(params: {
    orderId: string;
    userId: string;
    toStatus: OrderStatus;
    providerOrderId?: string | null;
    onChainTxSig?: string | null;
    refundStatus?: RefundStatus;
    refundTxSig?: string | null;
    errorMessage?: string | null;
    note?: string;
  }): ServerPaymentOrder {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.db
        .prepare("SELECT * FROM payment_orders WHERE order_id = ? AND user_id = ?")
        .get(params.orderId, params.userId);
      if (!existing) {
        throw new Error("Order not found for current user.");
      }
      const now = Date.now();
      const prevStatus = String(existing.status);

      // Automatically flag refund needed if on-chain succeeded but downstream failed
      const resolvedRefundStatus: RefundStatus =
        params.refundStatus ??
        (params.toStatus === "FAILED_ONCHAIN_REFUND_NEEDED"
          ? "PENDING_MANUAL"
          : params.toStatus === "REFUNDED"
            ? "REFUNDED"
            : (String(existing.refund_status) as RefundStatus));

      this.db
        .prepare(
          `UPDATE payment_orders
           SET status = ?,
               provider_order_id = COALESCE(?, provider_order_id),
               onchain_tx_sig = COALESCE(?, onchain_tx_sig),
               refund_status = ?,
               refund_tx_sig = COALESCE(?, refund_tx_sig),
               error_message = COALESCE(?, error_message),
               updated_at = ?
           WHERE order_id = ? AND user_id = ?`
        )
        .run(
          params.toStatus,
          params.providerOrderId ?? null,
          params.onChainTxSig ?? null,
          resolvedRefundStatus,
          params.refundTxSig ?? null,
          params.errorMessage ?? null,
          now,
          params.orderId,
          params.userId
        );

      this.db
        .prepare(
          `INSERT INTO reconciliation_events (id, order_id, from_status, to_status, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          `evt_${crypto.randomBytes(6).toString("hex")}`,
          params.orderId,
          prevStatus,
          params.toStatus,
          params.note ?? null,
          now
        );

      const updated = this.db
        .prepare("SELECT * FROM payment_orders WHERE order_id = ?")
        .get(params.orderId);
      this.db.exec("COMMIT");
      return rowToOrder(updated!);
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  listOrders(userId: string, environment: AppEnvironment): ServerPaymentOrder[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM payment_orders
         WHERE user_id = ? AND environment = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .all(userId, environment);
    return rows.map(rowToOrder);
  }

  listPendingRecoveryOrders(userId: string, environment: AppEnvironment): ServerPaymentOrder[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM payment_orders
         WHERE user_id = ? AND environment = ?
           AND status IN ('SUBMITTING', 'ONCHAIN_CONFIRMED', 'SETTLING', 'FAILED_ONCHAIN_REFUND_NEEDED')
         ORDER BY created_at DESC`
      )
      .all(userId, environment);
    return rows.map(rowToOrder);
  }

  listReconciliationEvents(orderId: string): ReconciliationEvent[] {
    const rows = this.db
      .prepare("SELECT * FROM reconciliation_events WHERE order_id = ? ORDER BY created_at ASC")
      .all(orderId);
    return rows.map((r) => ({
      id: String(r.id),
      orderId: String(r.order_id),
      fromStatus: r.from_status ? String(r.from_status) : null,
      toStatus: String(r.to_status),
      note: r.note ? String(r.note) : null,
      createdAt: Number(r.created_at),
    }));
  }

  findOrderByProviderOrderIdAnyUser(
    providerOrderId: string
  ): { order: ServerPaymentOrder; user: PersistentUser } | null {
    const oRow = this.db
      .prepare("SELECT * FROM payment_orders WHERE provider_order_id = ? LIMIT 1")
      .get(providerOrderId);
    if (!oRow) return null;
    const order = rowToOrder(oRow);
    const uRow = this.db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(order.userId);
    if (!uRow) return null;
    return {
      order,
      user: {
        id: String(uRow.id),
        email: uRow.email ? String(uRow.email) : null,
        walletAddress: uRow.wallet_address ? String(uRow.wallet_address) : null,
        authProvider: uRow.auth_provider ? String(uRow.auth_provider) : null,
        gaianProdUserId: uRow.gaian_prod_user_id ? String(uRow.gaian_prod_user_id) : null,
        createdAt: Number(uRow.created_at),
        lastSeenAt: Number(uRow.last_seen_at),
      },
    };
  }

  getGlobalProductionVolumeUsd(): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(settlement_usdc), 0) AS total
         FROM payment_orders
         WHERE environment = 'production'
           AND status IN ('SUBMITTING', 'ONCHAIN_CONFIRMED', 'SETTLING', 'MERCHANT_SETTLED', 'FAILED_ONCHAIN_REFUND_NEEDED')`
      )
      .get();
    return Number(row?.total ?? 0);
  }

  close(): void {
    this.db.close();
  }
}

let sharedDb: BahtFlowDatabase | null = null;
export function getBahtFlowDb(): BahtFlowDatabase {
  if (!sharedDb) {
    sharedDb = new BahtFlowDatabase();
  }
  return sharedDb;
}
