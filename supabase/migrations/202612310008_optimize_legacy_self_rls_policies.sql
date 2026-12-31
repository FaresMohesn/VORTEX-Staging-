-- VORTEX Staging: avoid per-row auth.uid() evaluation in legacy self-only policies.
DROP POLICY IF EXISTS pl_self ON public.playlog;
CREATE POLICY pl_self ON public.playlog FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS pr_self ON public.presence;
CREATE POLICY pr_self ON public.presence FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);
