-- BahtFlow Shared Atomic API Budget & Rate-Limit Counters (PostgreSQL RPC)
-- Survives Vercel serverless cold starts and horizontal scaling without extra paid services.

CREATE TABLE IF NOT EXISTS public.api_rate_budgets (
  bucket TEXT PRIMARY KEY,
  used_count BIGINT NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL
);

ALTER TABLE public.api_rate_budgets ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.consume_api_budget(
  p_bucket TEXT,
  p_limit BIGINT,
  p_now BIGINT,
  p_window_ms BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row public.api_rate_budgets%ROWTYPE;
  v_allowed BOOLEAN;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_bucket));

  SELECT * INTO v_row
  FROM public.api_rate_budgets
  WHERE bucket = p_bucket;

  IF NOT FOUND OR v_row.expires_at <= p_now THEN
    v_allowed := p_limit > 0;
    INSERT INTO public.api_rate_budgets (bucket, used_count, expires_at)
    VALUES (p_bucket, CASE WHEN v_allowed THEN 1 ELSE 0 END, p_now + p_window_ms)
    ON CONFLICT (bucket) DO UPDATE
      SET used_count = CASE WHEN v_allowed THEN 1 ELSE 0 END,
          expires_at = p_now + p_window_ms
    RETURNING * INTO v_row;
  ELSIF v_row.used_count < p_limit THEN
    v_allowed := TRUE;
    UPDATE public.api_rate_budgets
      SET used_count = v_row.used_count + 1
      WHERE bucket = p_bucket
      RETURNING * INTO v_row;
  ELSE
    v_allowed := FALSE;
  END IF;

  RETURN jsonb_build_object(
    'allowed', v_allowed,
    'used', v_row.used_count,
    'limit', p_limit,
    'expiresAt', v_row.expires_at
  );
END;
$$;
