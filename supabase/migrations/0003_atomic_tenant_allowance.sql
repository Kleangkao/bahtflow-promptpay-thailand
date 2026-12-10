-- BahtFlow Atomic Tenant-Wide Shared Allowance Enforcement (PostgreSQL RPC)
-- Uses pg_advisory_xact_lock to serialize concurrent production order reservations
-- across all users (including pending SUBMITTING/ONCHAIN_CONFIRMED/SETTLING orders)
-- so aggregate volume never exceeds Gaian's authorized shared tenant allowance.

CREATE OR REPLACE FUNCTION public.create_production_order_atomic(
  p_order_id TEXT,
  p_user_id TEXT,
  p_idempotency_key TEXT,
  p_environment TEXT,
  p_provider TEXT,
  p_provider_order_id TEXT,
  p_wallet_address TEXT,
  p_recipient_name TEXT,
  p_masked_identifier TEXT,
  p_qr_hash TEXT,
  p_amount_thb DOUBLE PRECISION,
  p_settlement_usdc DOUBLE PRECISION,
  p_fee_usdc DOUBLE PRECISION,
  p_fx_rate DOUBLE PRECISION,
  p_status TEXT,
  p_now BIGINT,
  p_tenant_allowance_usd DOUBLE PRECISION
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_existing public.payment_orders%ROWTYPE;
  v_created public.payment_orders%ROWTYPE;
  v_current_usd DOUBLE PRECISION;
BEGIN
  -- Serialize production allowance checks across all concurrent users
  IF p_environment = 'production' THEN
    PERFORM pg_advisory_xact_lock(7741001);
  END IF;

  -- Idempotency check first
  SELECT * INTO v_existing
  FROM public.payment_orders
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object('created', false, 'order', to_jsonb(v_existing));
  END IF;

  -- Enforce shared tenant-wide allowance across all users (including pending orders)
  IF p_environment = 'production' AND p_tenant_allowance_usd IS NOT NULL AND p_tenant_allowance_usd > 0 THEN
    SELECT COALESCE(SUM(settlement_usdc), 0) INTO v_current_usd
    FROM public.payment_orders
    WHERE environment = 'production'
      AND status IN (
        'SUBMITTING',
        'ONCHAIN_CONFIRMED',
        'SETTLING',
        'MERCHANT_SETTLED',
        'FAILED_ONCHAIN_REFUND_NEEDED'
      );

    IF (v_current_usd + COALESCE(p_settlement_usdc, 0)) > p_tenant_allowance_usd THEN
      RAISE EXCEPTION 'TENANT_ALLOWANCE_EXCEEDED: Shared allowance limit ($% USD) reached ($% USD used including pending orders).',
        round(p_tenant_allowance_usd::numeric, 2),
        round(v_current_usd::numeric, 2);
    END IF;
  END IF;

  INSERT INTO public.payment_orders (
    order_id, user_id, idempotency_key, environment, provider, provider_order_id,
    wallet_address, recipient_name, masked_identifier, qr_hash, amount_thb,
    settlement_usdc, fee_usdc, fx_rate, status, onchain_tx_sig, refund_status,
    refund_tx_sig, error_message, created_at, updated_at
  ) VALUES (
    p_order_id, p_user_id, p_idempotency_key, p_environment, p_provider, p_provider_order_id,
    p_wallet_address, p_recipient_name, p_masked_identifier, p_qr_hash, p_amount_thb,
    p_settlement_usdc, p_fee_usdc, p_fx_rate, p_status, NULL, 'NONE',
    NULL, NULL, p_now, p_now
  )
  RETURNING * INTO v_created;

  INSERT INTO public.reconciliation_events (id, order_id, from_status, to_status, note, created_at)
  VALUES (
    'evt_' || substr(md5(p_order_id || p_now::text), 1, 12),
    p_order_id,
    NULL,
    p_status,
    'Order created (atomic allowance reservation)',
    p_now
  );

  RETURN jsonb_build_object('created', true, 'order', to_jsonb(v_created));
END;
$$;
