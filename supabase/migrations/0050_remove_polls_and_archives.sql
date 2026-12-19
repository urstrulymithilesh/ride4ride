-- Ride4Ride — Phase 50: remove polls (0044/0047) and archiving (0045)
-- =====================================================================
-- Founder decision: polls and per-chat archiving are not wanted.
-- Archiving is redundant because every chat already expires
-- (auto_delete_at from 0002/0026). This drops both features' tables
-- and recreates unread_message_count() without the archives
-- exclusion (keeping 0048's active-snooze condition).
--
-- Safe on any replay path: everything is IF EXISTS. On a fresh
-- replay 0044/0045 create the tables and this file drops them.
-- =====================================================================

drop table if exists public.poll_votes cascade;
drop table if exists public.poll_options cascade;
drop table if exists public.polls cascade;
drop function if exists public.guard_poll_update();
drop table if exists public.conversation_archives cascade;

create or replace function public.unread_message_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
    left join public.conversation_reads r
      on r.conversation_id = c.id and r.user_id = auth.uid()
   where (c.participant_one = auth.uid() or c.participant_two = auth.uid())
     and m.sender_id <> auth.uid()
     and m.created_at > coalesce(r.last_read_at, '-infinity')
     and not exists (
       select 1 from public.conversation_mutes mu
        where mu.conversation_id = c.id
          and mu.user_id = auth.uid()
          and (mu.snoozed_until is null or mu.snoozed_until > now())
     );
$$;

revoke all on function public.unread_message_count() from public;
grant execute on function public.unread_message_count() to authenticated;
