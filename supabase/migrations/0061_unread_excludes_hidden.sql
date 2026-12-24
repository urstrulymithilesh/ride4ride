-- Ride4Ride — Phase 61: unread badge excludes hidden conversations
-- =====================================================================
-- "Delete for me" (0057) hides a conversation from the caller's
-- inbox, but unread_message_count() kept counting its incoming
-- messages — the dock dot lingered forever over a calm inbox.
-- Recreate the RPC (plain 0030/0051 form) minus conversations the
-- caller has hidden.
-- =====================================================================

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
       select 1 from public.conversation_hides h
        where h.conversation_id = c.id
          and h.user_id = auth.uid()
     );
$$;

revoke all on function public.unread_message_count() from public;
grant execute on function public.unread_message_count() to authenticated;
