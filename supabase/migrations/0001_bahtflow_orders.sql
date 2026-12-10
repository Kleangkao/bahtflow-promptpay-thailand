-- BahtFlow Production Database Schema (Supabase / PostgreSQL)
-- Mirrors src/lib/db/sqlite-store.ts so local SQLite development migrates
-- cleanly to Supabase Postgres without application-level rewrites.

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  wallet_address TEXT,
  auth_provider TEXT,
  created_at BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.auth_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.payment_orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  idempotency_key TEXT UNIQUE NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('demo', 'testnet', 'production')),
  provider TEXT NOT NULL,
  provider_order_id TEXT,
  recipient_name TEXT NOT NULL,
  masked_identifier TEXT NOT NULL,
  qr_hash TEXT NOT NULL,
  amount_thb DOUBLE PRECISION NOT NULL,
  settlement_usdc DOUBLE PRECISION NOT NULL,
  fee_usdc DOUBLE PRECISION NOT NULL,
  fx_rate DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL,
  onchain_tx_sig TEXT,
  refund_status TEXT NOT NULL DEFAULT 'NONE',
  refund_tx_sig TEXT,
  error_message TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_user_env
  ON public.payment_orders(user_id, environment, created_at DESC);

CREATE TABLE IF NOT EXISTS public.reconciliation_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES public.payment_orders(order_id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT,
  created_at BIGINT NOT NULL
);

-- Row-Level Security (RLS) for Supabase when authenticated via Supabase Auth
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliation_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_self_select ON public.users
  FOR SELECT USING (auth.uid()::text = id);

CREATE POLICY orders_owner_select ON public.payment_orders
  FOR SELECT USING (auth.uid()::text = user_id);
