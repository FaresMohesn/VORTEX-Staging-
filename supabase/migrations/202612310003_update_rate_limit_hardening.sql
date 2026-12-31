-- VORTEX Staging: separate per-device and per-IP ceilings and prune expired fingerprints.
ALTER TABLE public.vortex_client_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vortex_client_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vortex_client_rate_limits TO service_role;
CREATE INDEX IF NOT EXISTS vortex_client_rate_limits_last_request_idx
  ON public.vortex_client_rate_limits(last_request_at);

CREATE TABLE IF NOT EXISTS public.vortex_client_rate_cleanup_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_cleanup_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.vortex_client_rate_cleanup_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vortex_client_rate_cleanup_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vortex_client_rate_cleanup_state TO service_role;

CREATE OR REPLACE FUNCTION public.vortex_maybe_cleanup_client_rate_limits()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_due boolean := false;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('vortex-client-rate-cleanup')::bigint) THEN RETURN; END IF;
  INSERT INTO public.vortex_client_rate_cleanup_state(singleton, last_cleanup_at)
  VALUES(true, now() - interval '2 hours')
  ON CONFLICT(singleton) DO NOTHING;
  UPDATE public.vortex_client_rate_cleanup_state
     SET last_cleanup_at = now()
   WHERE singleton = true AND last_cleanup_at <= now() - interval '1 hour'
   RETURNING true INTO v_due;
  IF COALESCE(v_due, false) THEN
    DELETE FROM public.vortex_client_rate_limits
     WHERE last_request_at < now() - interval '24 hours';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.vortex_maybe_cleanup_client_rate_limits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vortex_maybe_cleanup_client_rate_limits() TO service_role;

CREATE OR REPLACE FUNCTION public.consume_vortex_client_rate(p_fingerprint text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_count integer;
BEGIN
  IF p_fingerprint IS NULL OR p_fingerprint !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
  PERFORM public.vortex_maybe_cleanup_client_rate_limits();
  INSERT INTO public.vortex_client_rate_limits(fingerprint,window_started,request_count,last_request_at)
  VALUES(p_fingerprint,now(),1,now())
  ON CONFLICT(fingerprint) DO UPDATE SET
    window_started = CASE WHEN now()-public.vortex_client_rate_limits.window_started >= interval '1 minute'
      THEN now() ELSE public.vortex_client_rate_limits.window_started END,
    request_count = CASE WHEN now()-public.vortex_client_rate_limits.window_started >= interval '1 minute'
      THEN 1 ELSE public.vortex_client_rate_limits.request_count+1 END,
    last_request_at = now()
  RETURNING request_count INTO v_count;
  RETURN v_count <= 120;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_vortex_client_rate(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_vortex_client_rate(text) TO service_role;

CREATE OR REPLACE FUNCTION public.consume_vortex_client_ip_rate(p_fingerprint text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_count integer;
BEGIN
  IF p_fingerprint IS NULL OR p_fingerprint !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
  PERFORM public.vortex_maybe_cleanup_client_rate_limits();
  INSERT INTO public.vortex_client_rate_limits(fingerprint,window_started,request_count,last_request_at)
  VALUES(p_fingerprint,now(),1,now())
  ON CONFLICT(fingerprint) DO UPDATE SET
    window_started = CASE WHEN now()-public.vortex_client_rate_limits.window_started >= interval '1 minute'
      THEN now() ELSE public.vortex_client_rate_limits.window_started END,
    request_count = CASE WHEN now()-public.vortex_client_rate_limits.window_started >= interval '1 minute'
      THEN 1 ELSE public.vortex_client_rate_limits.request_count+1 END,
    last_request_at = now()
  RETURNING request_count INTO v_count;
  RETURN v_count <= 600;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_vortex_client_ip_rate(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_vortex_client_ip_rate(text) TO service_role;
