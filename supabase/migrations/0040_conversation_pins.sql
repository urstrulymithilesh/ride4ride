-- Ride4Ride — Phase 40: per-user conversation pins
-- =====================================================================
-- conversation_pins lets a user pin a chat to the top of their own
-- inbox. Strictly personal: each row is visible/writable only by its
-- owner (same own-rows shape as conversation_reads writes in 0030),
-- so a pin never reveals anything about the other participant ---
-- it is not even visible to them.
--
-- Idempotent: table/index IF NOT EXISTS, policy drop+create.
-- =====================================================================

create table if not exists public.conversation_pins (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists conversation_pins_user_idx
  on public.conversation_pins (user_id);

alter table public.conversation_pins enable row level security;

drop policy if exists "pins: own rows" on public.conversation_pins;
create policy "pins: own rows"
  on public.conversation_pins
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
