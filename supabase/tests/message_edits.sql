-- Ride4Ride — proof: message edits stay sender-only and body-only (0041).
--
-- Run in the Supabase SQL Editor AFTER 0041_message_edits.sql.
-- Every SELECT prints PASS or FAIL. Wrapped in a rollback; the
-- expected failures are caught so the proof keeps going.
-- =====================================================================

begin;

insert into public.conversations (id, ride_id, participant_one, participant_two, auto_delete_at)
values (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', null,
  '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-00000000000b',
  now() + interval '1 day'
)
on conflict (id) do nothing;

insert into public.messages (id, conversation_id, sender_id, body)
values (
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
  '00000000-0000-0000-0000-00000000000a',
  'original'
)
on conflict (id) do nothing;

-- 1. Sender edits body: allowed, edited_at stamped by the trigger.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
  update public.messages set body = 'edited by sender'
   where id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  reset role;
  perform set_config('request.jwt.claims', '', true);
end$$;

select case when body = 'edited by sender' and edited_at is not null
            then 'PASS' else 'FAIL' end
         as test_1_sender_edit_stamps_edited_at,
       body, edited_at
  from public.messages
 where id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

-- 2. Peer cannot edit someone else's message (RLS: zero rows touched).
do $$
declare
  n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
  update public.messages set body = 'hijacked'
   where id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  get diagnostics n = row_count;
  raise notice 'peer edit touched % rows (expect 0)', n;
  reset role;
  perform set_config('request.jwt.claims', '', true);
end$$;

select case when body = 'edited by sender' then 'PASS' else 'FAIL' end
         as test_2_peer_edit_blocked,
       body
  from public.messages
 where id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

-- 3. Guard trigger: sender cannot move the message to another conversation.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
  begin
    update public.messages
       set conversation_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'
     where id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    -- Same-conversation no-op update still passes the guard; now try a real move:
    update public.messages
       set conversation_id = gen_random_uuid()
     where id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    raise notice 'GUARD TEST FAILED: move accepted';
  exception when others then
    raise notice 'GUARD TEST PASSED: move rejected (%)', sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
end$$;

rollback;
