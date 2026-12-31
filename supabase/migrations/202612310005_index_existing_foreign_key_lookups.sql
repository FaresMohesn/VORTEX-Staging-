-- VORTEX Staging: cover existing foreign-key lookups without changing application behavior.
CREATE INDEX IF NOT EXISTS friends_friend_id_idx
  ON public.friends(friend_id);
CREATE INDEX IF NOT EXISTS vortex_manual_payments_created_by_idx
  ON public.vortex_manual_payments(created_by);
CREATE INDEX IF NOT EXISTS vortex_support_replies_actor_id_idx
  ON public.vortex_support_replies(actor_id);
CREATE INDEX IF NOT EXISTS vortex_support_replies_ticket_id_idx
  ON public.vortex_support_replies(ticket_id);
