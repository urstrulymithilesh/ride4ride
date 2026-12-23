-- Ride4Ride — Phase 58: prompt-gated get-ride chats + phone sharing
-- =====================================================================
-- On 'get' rides the conversation starts gated: the starter (non-owner)
-- messages first, the owner can only answer with the Yes/No prompts,
-- and:
--   * "Yes, I do."      -> both reveal flags set (auto_reveal_conversation)
--   * "No, I found ..." -> conversation stays closed (enforced in app)
--
-- Phone sharing: the starter may share their profile phone number
-- automatically when the owner sends the Yes prompt. Controlled by a
-- per-conversation flag (initiator_share_phone, starter-settable) OR
-- a global profile flag (share_phone_automatically) — either on shares.
--
-- auto_reveal_conversation sets BOTH consent flags, which the 0002
-- guard triggers would normally forbid an owner from doing. The two
-- trigger functions are replaced with versions that honor a
-- transaction-local bypass flag ('ride4ride.auto_reveal') that only
-- the SECURITY DEFINER function below sets.
-- =====================================================================

alter table public.conversations
  add column if not exists initiator_share_phone boolean not null default false;

alter table public.profiles
  add column if not exists share_phone_automatically boolean not null default false;

-- Guard replacements: identical to 0002 except the auto-reveal bypass.
create or replace function public.set_ride_reveal_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  uid     uuid := auth.uid();
begin
  select owner_id into v_owner from public.rides where id = new.ride_id;
  if v_owner is null then
    raise exception 'ride % does not exist', new.ride_id;
  end if;
  new.owner_id := v_owner;
  if new.owner_id = new.viewer_id then
    raise exception 'owner cannot be their own reveal viewer';
  end if;

  if current_setting('ride4ride.auto_reveal', true) = 'on' then
    return new;
  end if;

  if uid = new.viewer_id then
    new.owner_agreed := false;
  elsif uid = new.owner_id then
    new.viewer_agreed := false;
  else
    new.owner_agreed := false;
    new.viewer_agreed := false;
  end if;
  return new;
end;
$$;

create or replace function public.guard_ride_reveal_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if new.ride_id <> old.ride_id
     or new.owner_id <> old.owner_id
     or new.viewer_id <> old.viewer_id then
    raise exception 'ride_id / owner_id / viewer_id are immutable';
  end if;
  if current_setting('ride4ride.auto_reveal', true) = 'on' then
    new.updated_at := now();
    return new;
  end if;
  if uid = old.owner_id and new.viewer_agreed <> old.viewer_agreed then
    raise exception 'owner cannot change the viewer''s consent';
  end if;
  if uid = old.viewer_id and new.owner_agreed <> old.owner_agreed then
    raise exception 'viewer cannot change the owner''s consent';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Owner-triggered mutual reveal for a conversation (get rides only).
create or replace function public.auto_reveal_conversation(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_convo  public.conversations;
  v_owner  uuid;
  v_type   public.ride_type;
  v_viewer uuid;
  v_existing public.ride_reveals;
begin
  if v_uid is null then
    raise exception 'authentication required';
  end if;

  select * into v_convo from public.conversations where id = p_conversation_id;
  if v_convo.id is null then
    raise exception 'conversation not found';
  end if;

  select owner_id, type into v_owner, v_type
  from public.rides where id = v_convo.ride_id;
  if v_owner is null or v_type <> 'get' then
    raise exception 'auto-reveal applies only to get rides';
  end if;
  if v_uid <> v_owner then
    raise exception 'only the ride owner can auto-reveal';
  end if;

  if v_convo.participant_one = v_owner then
    v_viewer := v_convo.participant_two;
  elsif v_convo.participant_two = v_owner then
    v_viewer := v_convo.participant_one;
  else
    raise exception 'ride owner is not part of this conversation';
  end if;

  perform set_config('ride4ride.auto_reveal', 'on', true);

  select * into v_existing from public.ride_reveals
  where ride_id = v_convo.ride_id and viewer_id = v_viewer;

  if v_existing.id is null then
    insert into public.ride_reveals (ride_id, viewer_id, owner_agreed, viewer_agreed)
    values (v_convo.ride_id, v_viewer, true, true);
  else
    update public.ride_reveals
    set owner_agreed = true, viewer_agreed = true
    where id = v_existing.id;
  end if;

  perform set_config('ride4ride.auto_reveal', 'off', true);
end;
$$;

revoke all on function public.auto_reveal_conversation(uuid) from public;
grant execute on function public.auto_reveal_conversation(uuid) to authenticated;

-- Starter sets their per-conversation phone-share flag (starter only).
create or replace function public.set_initiator_share_phone(
  p_conversation_id uuid,
  p_enabled         boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_convo public.conversations;
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'authentication required';
  end if;

  select * into v_convo from public.conversations where id = p_conversation_id;
  if v_convo.id is null then
    raise exception 'conversation not found';
  end if;

  select owner_id into v_owner from public.rides where id = v_convo.ride_id;
  if v_owner is null then
    raise exception 'ride not found';
  end if;
  if v_uid = v_owner then
    raise exception 'only the conversation starter can set this';
  end if;
  if v_uid <> v_convo.participant_one and v_uid <> v_convo.participant_two then
    raise exception 'not a participant';
  end if;

  update public.conversations
  set initiator_share_phone = p_enabled
  where id = p_conversation_id;
end;
$$;

revoke all on function public.set_initiator_share_phone(uuid, boolean) from public;
grant execute on function public.set_initiator_share_phone(uuid, boolean) to authenticated;

-- Post the starter's phone number as a chat message when sharing is
-- enabled (global profile flag OR per-conversation flag). Called by
-- the owner right after they send the Yes prompt. Idempotent.
create or replace function public.share_initiator_phone(p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_convo   public.conversations;
  v_owner   uuid;
  v_starter uuid;
  v_phone   text;
  v_global  boolean := false;
begin
  if v_uid is null then
    raise exception 'authentication required';
  end if;

  select * into v_convo from public.conversations where id = p_conversation_id;
  if v_convo.id is null then
    raise exception 'conversation not found';
  end if;

  select owner_id into v_owner from public.rides where id = v_convo.ride_id;
  if v_owner is null then
    raise exception 'ride not found';
  end if;
  if v_uid <> v_owner then
    raise exception 'only the ride owner can trigger phone sharing';
  end if;

  if v_convo.participant_one = v_owner then
    v_starter := v_convo.participant_two;
  elsif v_convo.participant_two = v_owner then
    v_starter := v_convo.participant_one;
  else
    raise exception 'ride owner is not part of this conversation';
  end if;

  select coalesce(share_phone_automatically, false) into v_global
  from public.profiles where id = v_starter;

  if not (coalesce(v_global, false) or coalesce(v_convo.initiator_share_phone, false)) then
    return false;
  end if;

  select phone into v_phone from public.profiles where id = v_starter;
  if v_phone is null or btrim(v_phone) = '' then
    return false;
  end if;

  if exists (
    select 1 from public.messages
    where conversation_id = p_conversation_id
      and sender_id = v_starter
      and body = v_phone
  ) then
    return false;
  end if;

  insert into public.messages (conversation_id, sender_id, body)
  values (p_conversation_id, v_starter, v_phone);

  return true;
end;
$$;

revoke all on function public.share_initiator_phone(uuid) from public;
grant execute on function public.share_initiator_phone(uuid) to authenticated;
