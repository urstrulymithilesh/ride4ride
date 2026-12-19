-- Ride4Ride — Phase 49: personal nicknames for chat partners
-- =====================================================================
-- conversation_nicknames: the name *I* use for this chat's other
-- participant. Strictly personal (own-rows RLS, same shape as pins
-- in 0040): invisible to the other participant, and only ever shown
-- in my own inbox/thread header in place of their display_name.
--
-- Idempotent: table/index IF NOT EXISTS, policy drop+create.
-- =====================================================================

create table if not exists public.conversation_nicknames (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  nickname        text not null check (char_length(btrim(nickname)) between 1 and 40),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists conversation_nicknames_user_idx
  on public.conversation_nicknames (user_id);

alter table public.conversation_nicknames enable row level security;

drop policy if exists "nicknames: own rows" on public.conversation_nicknames;
create policy "nicknames: own rows"
  on public.conversation_nicknames
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
