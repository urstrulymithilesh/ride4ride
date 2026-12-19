-- Ride4Ride — Phase 51: remove mute/snooze (0043/0048) and stars (0046)
-- =====================================================================
-- Founder decision: mute, search, mark-unread and starred were
-- cut as unwanted complexity. Search/mark-unread were UI-only and
-- need no DB change. This drops the mutes and stars tables and
-- recreates unread_message_count() in its plain 0030 form.
--
-- Safe on any replay path: everything is IF EXISTS. On a fresh
-- replay 0043/0046/0048 create their objects and this file drops
-- or replaces them.
-- =====================================================================

drop function if exists public.conversation_muted(uuid, uuid);
drop table if exists public.conversation_mutes cascade;
drop table if exists public.message_stars cascade;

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
     and m.created_at > coalesce(r.last_read_at, '-infinity');
$$;

revoke all on function public.unread_message_count() from public;
grant execute on function public.unread_message_count() to authenticated;
