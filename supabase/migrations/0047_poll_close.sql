-- Ride4Ride — Phase 47: poll closing
-- =====================================================================
-- polls.closed_at: null while open. The creator closes a poll by
-- setting closed_at once; a guard trigger freezes every other poll
-- column and forbids reopening. Restrictive policies on poll_votes
-- reject votes (insert or change) on closed polls, so the rule
-- holds even for direct API calls.
--
-- Idempotent: column IF NOT EXISTS, trigger/policy drop+create.
-- =====================================================================

alter table public.polls
  add column if not exists closed_at timestamptz;

create or replace function public.guard_poll_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.conversation_id is distinct from old.conversation_id
     or new.message_id is distinct from old.message_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'only closing a poll can change it';
  end if;
  if old.closed_at is not null then
    raise exception 'poll is already closed';
  end if;
  return new;
end;
$$;

drop trigger if exists polls_guard_update on public.polls;
create trigger polls_guard_update
  before update on public.polls
  for each row execute function public.guard_poll_update();

drop policy if exists "polls: creator closes" on public.polls;
create policy "polls: creator closes"
  on public.polls
  for update
  to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

drop policy if exists "poll votes: no votes on closed polls" on public.poll_votes;
create policy "poll votes: no votes on closed polls"
  on public.poll_votes
  as restrictive
  for insert
  to authenticated
  with check (exists (
    select 1 from public.polls p
     where p.id = poll_votes.poll_id
       and p.closed_at is null
  ));

drop policy if exists "poll votes: no changes on closed polls" on public.poll_votes;
create policy "poll votes: no changes on closed polls"
  on public.poll_votes
  as restrictive
  for update
  to authenticated
  using (exists (
    select 1 from public.polls p
     where p.id = poll_votes.poll_id
       and p.closed_at is null
  ))
  with check (exists (
    select 1 from public.polls p
     where p.id = poll_votes.poll_id
       and p.closed_at is null
  ));

comment on column public.polls.closed_at is
  'Null while the poll accepts votes. Set once by the creator to close (0047).';
