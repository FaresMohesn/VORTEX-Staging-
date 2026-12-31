-- VORTEX Staging: make release rollback one atomic database operation.
CREATE OR REPLACE FUNCTION public.admin_rollback_vortex_release(p_release_id bigint)
RETURNS TABLE(release_id bigint, release_version text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_version text;
  v_channel text;
  v_storage_path text;
  v_file_size bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('vortex-release-rollback')::bigint);
  SELECT r.version, r.channel, r.storage_path, r.file_size
    INTO v_version, v_channel, v_storage_path, v_file_size
    FROM public.vortex_releases r
   WHERE r.id = p_release_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'release_not_found'; END IF;
  IF v_channel <> 'stable' THEN RAISE EXCEPTION 'stable_release_required'; END IF;
  IF v_storage_path IS NULL OR v_file_size IS NULL OR v_file_size < 1 OR v_file_size > 314572800 THEN
    RAISE EXCEPTION 'release_file_metadata_invalid';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'vortex-releases' AND o.name = v_storage_path
  ) THEN
    RAISE EXCEPTION 'release_storage_object_missing';
  END IF;

  UPDATE public.vortex_releases
  SET is_active = false, force_rollback = false, updated_at = now()
  WHERE channel = 'stable' AND id <> p_release_id;

  UPDATE public.vortex_releases
  SET is_active = true, rollout_percentage = 100, force_rollback = true, updated_at = now()
  WHERE id = p_release_id;

  RETURN QUERY SELECT p_release_id, v_version;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_rollback_vortex_release(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rollback_vortex_release(bigint) TO service_role;
