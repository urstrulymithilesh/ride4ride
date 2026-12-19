-- Ride4Ride — Phase 44: in-chat polls
-- =====================================================================
-- A poll is a message (the question) plus 2-4 options and one vote
-- per user. polls.message_id is unique: one poll per message.
--
-- RLS: polls/options/votes follow the conversation -- both
-- participants can read everything (counts are the point of a poll);
-- only the creator writes poll/option rows; votes are insert/update
-- your own row only. Vote rows carry no message content.
--
-- Realtime: votes join the publication so open threads update live.
-- Idempotent: tables/index IF NOT EXISTS, policy drop+create.
-- =====================================================================

create table if not exists public.polls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id      uuid not null unique references public.messages (id) on delete cascade,
  created_by      uuid not null references auth.users (id) on delete cascade,
  created_at      timestamptz not null default now()
);

create index if not exists polls_conversation_idx
  on public.polls (conversation_id);

create table if not exists public.poll_options (
  id        uuid primary key default gen_random_uuid(),
  poll_id   uuid not null references public.polls (id) on delete cascade,
  position  integer not null check (position between 0 and 3),
  label     text not null check (char_length(btrim(label)) between 1 and 80),
  unique (poll_id, position)
);

create table if not exists public.poll_votes (
  poll_id   uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

alter table public.polls         enable row level security;
alter table public.poll_options  enable row level security;
alter table public.poll_votes    enable row level security;

-- polls -----------------------------------------------------------------
drop policy if exists "polls: participants can read" on public.polls;
create policy "polls: participants can read"
  on public.polls for select to authenticated
  using (exists (
    select 1 from public.conversations c
     where c.id = polls.conversation_id
       and (select auth.uid()) in (c.participant_one, c.participant_two)
  ));

drop policy if exists "polls: creator creates" on public.polls;
create policy "polls: creator creates"
  on public.polls for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and exists (
      select 1 from public.conversations c
     where c.id = polls.conversation_id
       and (select auth.uid()) in (c.participant_one, c.participant_two)
    )
  );

-- poll_options ------------------------------------------------------------
drop policy if exists "poll options: participants can read" on public.poll_options;
create policy "poll options: participants can read"
  on public.poll_options for select to authenticated
  using (exists (
    select 1
      from public.polls p
      join public.conversations c on c.id = p.conversation_id
     where p.id = poll_options.poll_id
       and (select auth.uid()) in (c.participant_one, c.participant_two)
  ));

drop policy if exists "poll options: creator creates" on public.poll_options;
create policy "poll options: creator creates"
  on public.poll_options for insert to authenticated
  with check (exists (
    select 1 from public.polls p
     where p.id = poll_options.poll_id
       and p.created_by = (select auth.uid())
  ));

-- poll_votes ---------------------------------------------------------------
drop policy if exists "poll votes: participants can read" on public.poll_votes;
create policy "poll votes: participants can read"
  on public.poll_votes for select to authenticated
  using (exists (
    select 1
      from public.polls p
      join public.conversations c on c.id = p.conversation_id
     where p.id = poll_votes.poll_id
       and (select auth.uid()) in (c.participant_one, c.participant_two)
  ));

drop policy if exists "poll votes: participants vote as self" on public.poll_votes;
create policy "poll votes: participants vote as self"
  on public.poll_votes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
        from public.polls p
        join public.conversations c on c.id = p.conversation_id
       where p.id = poll_votes.poll_id
         and (select auth.uid()) in (c.participant_one, c.participant_two)
    )
  );

drop policy if exists "poll votes: change own vote" on public.poll_votes;
create policy "poll votes: change own vote"
  on public.poll_votes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'poll_votes'
  ) then
    alter publication supabase_realtime add table public.poll_votes;
  end if;
end$$;
