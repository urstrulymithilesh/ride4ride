-- Ride4Ride — Phase 54: thumbs-up only reactions
-- =====================================================================
-- Founder decision: heart reaction removed; the only reaction is
-- 👍, toggled by double-tapping a message and not displayed in
-- the UI. Tightens the 0053 CHECK to the single allowed emoji and
-- deletes any existing ❤️ rows.
--
-- Idempotent: delete + drop/add constraint are repeatable.
-- =====================================================================

delete from public.message_reactions where emoji <> '👍';

alter table public.message_reactions
  drop constraint if exists message_reactions_emoji_check;
alter table public.message_reactions
  add constraint message_reactions_emoji_check
  check (emoji = '👍');
