-- Ride4Ride — Phase 45: per-user conversation archiving
-- =====================================================================
-- conversation_archives works like pins (0040) and mutes (0043):
-- strictly personal, own-rows RLS, invisible to the peer. Archived
-- chats leave the All/Unread inbox tabs and appear under Archived.
--
-- unread_message_count() (recreated in 0043) gains one more
-- exclusion: archived conversations no longer bump the dock badge,
-- same as muted ones.
--
-- Idempotent: table/index IF NOT EXISTS, policy drop+create,
-- function CREATE OR REPLACE.
-- =====================================================================

create table if not exists public.conversation_archives (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists conversation_archives_user_idx
  on public.conversation_archives (user_id);

alter table public.conversation_archives enable row level security;

drop policy if exists "archives: own rows" on public.conversation_archives;
create policy "archives: own rows"
  on public.conversation_archives
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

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
     )
     and not exists (
       select 1 from public.conversation_archives ar
        where ar.conversation_id = c.id
          and ar.user_id = auth.uid()
     );
$$;

revoke all on function public.unread_message_count() from public;
grant execute on function public.unread_message_count() to authenticated;
