-- Ride4Ride — Phase 37: close the wanted_routes write path
-- =====================================================================
-- The wanted-routes feature was removed from the app (4e089c1 deleted
-- src/lib/wanted-routes.ts, src/app/rides/wanted/actions.ts and the
-- form), but its table kept the 0012 INSERT policy: anyone holding
-- the public anon key could insert unowned rows directly via
-- PostgREST, with no app endpoint (and therefore no rate limit) in
-- front of it any more.
--
-- This closes writes only. Rows already captured stay readable by
-- their owner (0010 "read own" untouched) and by service_role, so
-- the demand data is preserved; reviving the feature later is a
-- matter of restoring its policies.
--
-- Idempotent: policy drops are IF EXISTS, revokes are repeatable.
-- =====================================================================

drop policy if exists "wanted_routes: anon inserts unowned" on public.wanted_routes;
drop policy if exists "wanted_routes: insert unowned or own" on public.wanted_routes;

revoke insert, update, delete on public.wanted_routes from anon, authenticated;

comment on table public.wanted_routes is
  'Routes people looked for and did not find. Feature removed from the app (4e089c1); writes closed in 0037. Rows preserved, never auto-deleted.';
