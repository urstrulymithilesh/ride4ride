-- Ride4Ride — Phase 60: replica identity full for realtime tables
-- =====================================================================
-- Supabase Realtime cannot deliver filtered UPDATE/DELETE
-- postgres_changes events reliably without REPLICA IDENTITY FULL:
-- with the default (PK-only identity), a filter on a non-PK column
-- (ride_id on ride_reveals, conversation_id on messages) silently
-- drops updates/deletes — reveal flips, unsends, and edits never
-- reached the other device live. INSERTs (new-row filters) worked,
-- which is why messages arrived but reveals/unsends lagged.
--
-- FULL logs the complete old/new rows, so filtered change events
-- match on every column. Tables are tiny (24h-expiring chat data),
-- so the extra WAL is negligible.
-- =====================================================================

alter table public.ride_reveals replica identity full;
alter table public.messages replica identity full;
