-- Ride4Ride — Phase 43: per-conversation push muting
-- =====================================================================
-- conversation_mutes: a user mutes notifications for one chat.
-- Strictly personal (own-rows RLS, same shape as pins in 0040):
-- muting hides nothing from anyone and is invisible to the peer.
--
-- Two effects:
--   1. unread_message_count() (0030) is recreated to exclude muted
--      conversations, so the dock badge stays quiet too.
--   2. conversation_muted(p_conversation_id, p_user_id) lets the
--      SENDER's server action ask "is the recipient muting this?"
--      before pushing. The function is scoped: the caller must be a
--      participant of that conversation, otherwise false -- so it
--      cannot be used to probe third parties' mute state.
--
-- Idempotent: table/index IF NOT EXISTS, policy drop+create,
-- functions CREATE OR REPLACE.
-- =====================================================================

create table if not exists public.conversation_mutes (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists conversation_mutes_user_idx
  on public.conversation_mutes (user_id);

alter table public.conversation_mutes enable row level security;

drop policy if exists "mutes: own rows" on public.conversation_mutes;
create policy "mutes: own rows"
  on public.conversation_mutes
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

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
       and (select auth.uid()) in (c.participant_one, c.participant_two)
  );
$$;

revoke all on function public.conversation_muted(uuid, uuid) from public;
grant execute on function public.conversation_muted(uuid, uuid) to authenticated;

-- Recreated from 0030 with muted conversations excluded.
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
     );
$$;

revoke all on function public.unread_message_count() from public;
grant execute on function public.unread_message_count() to authenticated;
