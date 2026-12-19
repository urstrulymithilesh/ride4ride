-- Ride4Ride — Phase 42: pinned message per conversation
-- =====================================================================
-- conversations.pinned_message_id: at most one pinned message per
-- chat, shared by both participants (unlike the per-user inbox pins
-- in 0040). The thread shows it in a banner under the header; either
-- participant may pin/unpin.
--
-- Safety: a guard trigger freezes every other conversation column
-- (participants, ride, timestamps) and requires the pinned message
-- to belong to this conversation. Deleting the pinned message
-- clears the pin via ON DELETE SET NULL.
--
-- Idempotent: column IF NOT EXISTS, trigger/policy drop+create.
-- =====================================================================

alter table public.conversations
  add column if not exists pinned_message_id uuid
    references public.messages (id) on delete set null;

create or replace function public.guard_conversation_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.ride_id is distinct from old.ride_id
     or new.participant_one is distinct from old.participant_one
     or new.participant_two is distinct from old.participant_two
     or new.created_at is distinct from old.created_at
     or new.auto_delete_at is distinct from old.auto_delete_at then
    raise exception 'only the pinned message can change';
  end if;
  if new.pinned_message_id is not null and not exists (
    select 1 from public.messages m
     where m.id = new.pinned_message_id
       and m.conversation_id = new.id
  ) then
    raise exception 'pinned message must belong to this conversation';
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_guard_update on public.conversations;
create trigger conversations_guard_update
  before update on public.conversations
  for each row execute function public.guard_conversation_update();

drop policy if exists "conversations: participants can pin" on public.conversations;
create policy "conversations: participants can pin"
  on public.conversations
  for update
  to authenticated
  using ((select auth.uid()) in (participant_one, participant_two))
  with check ((select auth.uid()) in (participant_one, participant_two));

comment on column public.conversations.pinned_message_id is
  'The shared pinned message for this chat (0042). Null = nothing pinned.';
