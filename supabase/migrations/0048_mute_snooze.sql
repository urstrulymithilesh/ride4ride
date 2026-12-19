-- Ride4Ride — Phase 48: timed snoozes on conversation mutes
-- =====================================================================
-- Extends conversation_mutes (0043) with snoozed_until: null means
-- muted forever (existing rows keep that meaning), a timestamp
-- means muted until then. Expired snooze rows are inert -- both
-- readers below treat them as unmuted, and the row can simply be
-- re-armed by updating snoozed_until.
--
-- conversation_muted() and unread_message_count() are recreated
-- with the active-snooze condition added to their mute checks.
--
-- Idempotent: column IF NOT EXISTS, functions CREATE OR REPLACE.
-- =====================================================================

alter table public.conversation_mutes
  add column if not exists snoozed_until timestamptz;

create or replace function public.conversation_muted(
  p_conversation_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.conversation_mutes mu
      join public.conversations c on c.id = mu.conversation_id
     where mu.conversation_id = p_conversation_id
       and mu.user_id = p_user_id
       and (mu.snoozed_until is null or mu.snoozed_until > now())
       and (select auth.uid()) in (c.participant_one, c.participant_two)
  );
$$;

revoke all on function public.conversation_muted(uuid, uuid) from public;
grant execute on function public.conversation_muted(uuid, uuid) to authenticated;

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
     )
     and not exists (
       select 1 from public.conversation_archives ar
        where ar.conversation_id = c.id
          and ar.user_id = auth.uid()
     );
$$;

revoke all on function public.unread_message_count() from public;
grant execute on function public.unread_message_count() to authenticated;

comment on column public.conversation_mutes.snoozed_until is
  'Null = muted forever. Future timestamp = snoozed until then. Past = inert.';
