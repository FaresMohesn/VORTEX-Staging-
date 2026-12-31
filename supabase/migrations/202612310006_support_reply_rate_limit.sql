-- VORTEX Staging: tighter throttling for public ticket replies.
CREATE OR REPLACE FUNCTION public.consume_vortex_support_reply_rate(p_fingerprint text)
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
  RETURN v_count <= 10;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_vortex_support_reply_rate(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_vortex_support_reply_rate(text) TO service_role;