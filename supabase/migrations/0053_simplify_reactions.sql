-- Ride4Ride — Phase 53: simplify reactions to 👍/❤️, one per user
-- =====================================================================
-- Founder decision: in a 1:1 chat, reaction counts are meaningless
-- and six emoji is sprawl. Reactions become a binary pick: 👍 or
-- ❤️, at most one per user per message (the PK becomes
-- (message_id, user_id); picking the other emoji switches yours).
--
-- Existing rows: anything other than 👍/❤️ is deleted, and if a
-- user somehow held several emoji on one message only one row
-- (lowest ctid) survives, before the new PK/CHECK are applied.
--
-- Idempotent: deletes/guards are repeatable on a clean table.
-- =====================================================================

delete from public.message_reactions
 where emoji not in ('👍', '❤️');

delete from public.message_reactions a
 using public.message_reactions b
 where a.message_id = b.message_id
   and a.user_id = b.user_id
   and a.ctid > b.ctid;

alter table public.message_reactions
  drop constraint if exists message_reactions_pkey;
alter table public.message_reactions
  add primary key (message_id, user_id);

alter table public.message_reactions
  drop constraint if exists message_reactions_emoji_check;
alter table public.message_reactions
  add constraint message_reactions_emoji_check
  check (emoji in ('👍', '❤️'));
