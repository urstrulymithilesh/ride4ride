-- Ride4Ride — Phase 59: auto-reveal also for offer rides
-- =====================================================================
-- 0058's auto_reveal_conversation() restricted itself to 'get' rides
-- (the original handshake only existed there). The offer flow now
-- auto-reveals the route the same way when the owner sends the
-- "Are you still available?" prompt, so the type check is dropped:
-- the caller must still be the ride owner and a participant, and the
-- trigger bypass from 0058 is unchanged.
-- =====================================================================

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

  select owner_id into v_owner from public.rides where id = v_convo.ride_id;
  if v_owner is null then
    raise exception 'ride not found';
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
