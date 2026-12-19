-- Ride4Ride — Phase 46: per-user starred messages
-- =====================================================================
-- message_stars: a private bookmark list. One row per
-- (message, user); only the owner can read/write their rows
-- (insert additionally requires participation in the message's
-- conversation, so a star can never point outside your own chats).
-- The other participant learns nothing about your stars.
--
-- Realtime: joined to the publication so a star made on one device
-- appears on another (own-rows RLS scopes delivery to the owner).
-- Idempotent: table/index IF NOT EXISTS, policy drop+create.
-- =====================================================================

create table if not exists public.message_stars (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index if not exists message_stars_user_idx
  on public.message_stars (user_id);

alter table public.message_stars enable row level security;

drop policy if exists "stars: own rows read" on public.message_stars;
create policy "stars: own rows read"
  on public.message_stars
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "stars: participants star as self" on public.message_stars;
create policy "stars: participants star as self"
  on public.message_stars
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
        from public.messages m
        join public.conversations c on c.id = m.conversation_id
       where m.id = message_stars.message_id
         and (select auth.uid()) in (c.participant_one, c.participant_two)
    )
  );

drop policy if exists "stars: remove own" on public.message_stars;
create policy "stars: remove own"
  on public.message_stars
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'message_stars'
  ) then
    alter publication supabase_realtime add table public.message_stars;
  end if;
end$$;
