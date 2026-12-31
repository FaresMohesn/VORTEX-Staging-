-- VORTEX Staging: close legacy social privacy/transition gaps while the full V21-V24 layer is staged.
DROP POLICY IF EXISTS pr_friends_sel ON public.presence;
DROP POLICY IF EXISTS pl_friends_sel ON public.playlog;
CREATE OR REPLACE FUNCTION public.vortex_guard_friend_insert_legacy()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF auth.uid() IS DISTINCT FROM NEW.user_id THEN RAISE EXCEPTION 'friend_request_sender_mismatch'; END IF;
  IF NEW.status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'friend_request_must_start_pending'; END IF;
  IF NEW.user_id = NEW.friend_id THEN RAISE EXCEPTION 'friend_request_self_not_allowed'; END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.vortex_guard_friend_insert_legacy() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS vortex_guard_friend_insert_legacy_trg ON public.friends;
CREATE TRIGGER vortex_guard_friend_insert_legacy_trg BEFORE INSERT ON public.friends FOR EACH ROW EXECUTE FUNCTION public.vortex_guard_friend_insert_legacy();
CREATE OR REPLACE FUNCTION public.vortex_guard_friend_update_legacy()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.friend_id IS DISTINCT FROM OLD.friend_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'friend_request_fields_immutable';
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF auth.uid() = OLD.friend_id THEN
    IF OLD.status <> 'pending' OR NEW.status NOT IN ('accepted','declined') THEN RAISE EXCEPTION 'invalid_friend_recipient_transition'; END IF;
  ELSIF auth.uid() = OLD.user_id THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'cancelled' THEN RAISE EXCEPTION 'invalid_friend_sender_transition'; END IF;
  ELSE RAISE EXCEPTION 'not_a_friend_request_participant';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.vortex_guard_friend_update_legacy() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS vortex_guard_friend_update_legacy_trg ON public.friends;
CREATE TRIGGER vortex_guard_friend_update_legacy_trg BEFORE UPDATE ON public.friends FOR EACH ROW EXECUTE FUNCTION public.vortex_guard_friend_update_legacy();
DROP POLICY IF EXISTS ad_sel ON public.acct_devices;
CREATE POLICY ad_sel ON public.acct_devices FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
DROP POLICY IF EXISTS as_sel ON public.acct_sub;
CREATE POLICY as_sel ON public.acct_sub FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
DROP POLICY IF EXISTS fr_del ON public.friends;
DROP POLICY IF EXISTS fr_ins ON public.friends;
DROP POLICY IF EXISTS fr_sel ON public.friends;
DROP POLICY IF EXISTS fr_upd ON public.friends;
CREATE POLICY fr_del ON public.friends FOR DELETE TO authenticated USING ((select auth.uid()) = user_id OR (select auth.uid()) = friend_id);
CREATE POLICY fr_ins ON public.friends FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id AND status = 'pending' AND user_id <> friend_id);
CREATE POLICY fr_sel ON public.friends FOR SELECT TO authenticated USING ((select auth.uid()) = user_id OR (select auth.uid()) = friend_id);
CREATE POLICY fr_upd ON public.friends FOR UPDATE TO authenticated USING ((select auth.uid()) = friend_id OR (select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = friend_id OR (select auth.uid()) = user_id);
DROP POLICY IF EXISTS own_delete ON public.profiles;
DROP POLICY IF EXISTS own_insert ON public.profiles;
DROP POLICY IF EXISTS own_select ON public.profiles;
DROP POLICY IF EXISTS own_update ON public.profiles;
CREATE POLICY own_delete ON public.profiles FOR DELETE TO authenticated USING ((select auth.uid()) = id);
CREATE POLICY own_insert ON public.profiles FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = id);
CREATE POLICY own_select ON public.profiles FOR SELECT TO authenticated USING ((select auth.uid()) = id);
CREATE POLICY own_update ON public.profiles FOR UPDATE TO authenticated USING ((select auth.uid()) = id) WITH CHECK ((select auth.uid()) = id);
DROP POLICY IF EXISTS pp_self ON public.pubprofile;
CREATE POLICY pp_self_insert ON public.pubprofile FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY pp_self_update ON public.pubprofile FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY pp_self_delete ON public.pubprofile FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
