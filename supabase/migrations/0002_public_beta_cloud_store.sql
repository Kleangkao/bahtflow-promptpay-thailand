-- BahtFlow Public Mainnet Beta Cloud Persistence Migration (Supabase / PostgreSQL)
-- Extends 0001_bahtflow_orders.sql with:
--   1. users.gaian_prod_user_id & wallet_address lookup index (persistent wallet + KYC identity)
--   2. payment_orders.wallet_address & provider_order_id index (multi-wallet isolation & fast reconciliation)
--   3. user_activity_states (persistent per-user Activity & private recipient annotations)
--   4. used_nonces (cross-instance replay protection for Ed25519 ownership & DFlow swap tokens)

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS gaian_prod_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_users_wallet_address
  ON public.users(wallet_address)
  WHERE wallet_address IS NOT NULL;

ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS wallet_address TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_provider_id
  ON public.payment_orders(provider_order_id)
  WHERE provider_order_id IS NOT NULL;

-- Atomic concurrency enforcement at the database level:
-- guarantees at most one in-flight production payment per user even under parallel requests.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_prod_order_per_user
  ON public.payment_orders(user_id)
  WHERE environment = 'production'
    AND status IN ('SUBMITTING', 'ONCHAIN_CONFIRMED', 'SETTLING', 'FAILED_ONCHAIN_REFUND_NEEDED');

CREATE TABLE IF NOT EXISTS public.user_activity_states (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  state_json JSONB NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.used_nonces (
  nonce TEXT PRIMARY KEY,
  expires_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_used_nonces_expires
  ON public.used_nonces(expires_at);

-- Enable RLS (server-side Next.js routes authenticate via SUPABASE_SERVICE_ROLE_KEY)
ALTER TABLE public.auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.used_nonces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS activity_owner_select ON public.user_activity_states;
CREATE POLICY activity_owner_select ON public.user_activity_states
  FOR SELECT USING (auth.uid()::text = user_id);
