-- Ride4Ride — Phase 38: message replies (quote a specific message)
-- =====================================================================
-- Adds messages.reply_to_id: a nullable self-reference set when a
-- sender replies to one earlier message in the same conversation.
-- The thread renders it as a quote block above the reply body.
--
-- No new RLS surface: existing messages policies already scope every
-- read/write to conversation participants, and the send action
-- verifies the reply target belongs to the same conversation.
-- Deleting the quoted message sets the pointer null (quote renders
-- as unavailable) rather than deleting the reply.
--
-- Idempotent: ADD COLUMN / CREATE INDEX IF NOT EXISTS.
-- =====================================================================

alter table public.messages
  add column if not exists reply_to_id uuid
    references public.messages (id) on delete set null;

create index if not exists messages_reply_to_idx
  on public.messages (reply_to_id);

comment on column public.messages.reply_to_id is
  'Optional quote target: the message this one replies to, same conversation. Null for plain messages.';
