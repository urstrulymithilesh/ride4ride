-- Ride4Ride — Phase 41: message editing
-- =====================================================================
-- Adds messages.edited_at (null until edited) and lets a sender edit
-- the BODY of their own message. Everything else about the row --
-- conversation, sender, image, reply target, timestamps -- is frozen
-- by a guard trigger, so an edit can never move, reattribute, or
-- re-image a message. RLS: sender-only UPDATE (mirrors the existing
-- sender-only DELETE); the other participant gets the new body via
-- Realtime only because they are a participant.
--
-- Idempotent: column IF NOT EXISTS, trigger drop+create.
-- =====================================================================

alter table public.messages
  add column if not exists edited_at timestamptz;

create or replace function public.guard_message_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.conversation_id is distinct from old.conversation_id
     or new.sender_id is distinct from old.sender_id
     or new.image_url is distinct from old.image_url
     or new.reply_to_id is distinct from old.reply_to_id
     or new.created_at is distinct from old.created_at
     or new.auto_delete_at is distinct from old.auto_delete_at then
    raise exception 'only the message body can be edited';
  end if;
  new.edited_at := now();
  return new;
end;
$$;

drop trigger if exists messages_guard_update on public.messages;
create trigger messages_guard_update
  before update on public.messages
  for each row execute function public.guard_message_update();

drop policy if exists "messages: sender edits own" on public.messages;
create policy "messages: sender edits own"
  on public.messages
  for update
  to authenticated
  using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()));

comment on column public.messages.edited_at is
  'Null until the sender edits the body. Set by the guard-message-update trigger.';
