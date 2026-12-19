-- Ride4Ride — Phase 55: remove conversation pins (0040)
-- =====================================================================
-- Founder decision: inbox conversation pinning is not wanted
-- (chats are temporary and sort by recent activity). Drops the
-- table added in 0040; the app no longer references it.
--
-- Safe on any replay path: everything is IF EXISTS.
-- =====================================================================

drop table if exists public.conversation_pins cascade;
