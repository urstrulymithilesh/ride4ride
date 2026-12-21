-- Ride4Ride — Phase 56: remove conversation nicknames (0049)
-- =====================================================================
-- Founder decision: per-chat nicknames are not wanted. Drops the
-- table added in 0049; the app no longer references it (names come
-- from profiles.display_name everywhere again).
--
-- Safe on any replay path: IF EXISTS.
-- =====================================================================

drop table if exists public.conversation_nicknames cascade;
