-- Ride4Ride — Phase 39: emoji reactions on messages
-- =====================================================================
-- message_reactions: one row per (message, user, emoji). A user may
-- hold several different emoji on one message; toggling the same
-- emoji again removes their row (handled in the client).
--
-- RLS mirrors messages: only the two participants of the message's
-- conversation can read reactions, react as themselves, or remove
-- their own reaction. No message content is exposed -- a reaction
-- row is (message_id, user_id, emoji) and nothing else.
--
-- Realtime: joined to the publication so open threads update live.
-- Idempotent: table/index IF NOT EXISTS, policy drop+create.
-- =====================================================================

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create index if not exists message_reactions_message_idx
  on public.message_reactions (message_id);

alter table public.message_reactions enable row level security;

drop policy if exists "reactions: participants can read" on public.message_reactions;
create policy "reactions: participants can read"
  on public.message_reactions
  for select
  to authenticated
  using (
    exists (
      select 1
        from public.messages m
        join public.conversations c on c.id = m.conversation_id
       where m.id = message_reactions.message_id
         and (select auth.uid()) in (c.participant_one, c.participant_two)
    )
  );

drop policy if exists "reactions: participants react as self" on public.message_reactions;
create policy "reactions: participants react as self"
  on public.message_reactions
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
        from public.messages m
        join public.conversations c on c.id = m.conversation_id
       where m.id = message_reactions.message_id
         and (select auth.uid()) in (c.participant_one, c.participant_two)
    )
  );

drop policy if exists "reactions: remove own" on public.message_reactions;
create policy "reactions: remove own"
  on public.message_reactions
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'message_reactions'
  ) then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end$$;
