-- Ride4Ride — Phase 57: per-user conversation hides ("Delete for me")
-- =====================================================================
-- A participant can hide a conversation for themselves only: the row
-- stays for the other participant, images stay, only the caller's
-- inbox/thread view of it goes away. "Delete for both" remains the
-- existing full delete in actions.ts. RLS: a row is visible/writable
-- only by its owner, and only for a conversation they participate in.
-- =====================================================================

create table if not exists public.conversation_hides (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  hidden_at       timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

alter table public.conversation_hides enable row level security;

drop policy if exists conversation_hides_select on public.conversation_hides;
create policy conversation_hides_select on public.conversation_hides
  for select
  using ((select auth.uid()) = user_id);

drop policy if exists conversation_hides_insert on public.conversation_hides;
create policy conversation_hides_insert on public.conversation_hides
  for insert
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (select auth.uid()) in (c.participant_one, c.participant_two)
    )
  );

drop policy if exists conversation_hides_delete on public.conversation_hides;
create policy conversation_hides_delete on public.conversation_hides
  for delete
  using ((select auth.uid()) = user_id);
