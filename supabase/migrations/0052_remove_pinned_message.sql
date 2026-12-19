-- Ride4Ride — Phase 52: remove the pinned-message feature (0042)
-- =====================================================================
-- Founder decision: an in-thread pinned message is not wanted.
-- (Inbox conversation pins from 0040 are a separate feature and
-- stay.) Drops the column, its UPDATE policy, and the guard
-- trigger/function that protected it.
--
-- Safe on any replay path: everything is IF EXISTS. On a fresh
-- replay 0042 adds the column and this file drops it.
-- =====================================================================

drop trigger if exists conversations_guard_update on public.conversations;
drop function if exists public.guard_conversation_update();
drop policy if exists "conversations: participants can pin" on public.conversations;
alter table public.conversations
  drop column if exists pinned_message_id;
