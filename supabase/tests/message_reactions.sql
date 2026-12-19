-- Ride4Ride — proof: message reactions are participant-visible only (0039).
--
-- Run in the Supabase SQL Editor AFTER 0039_message_reactions.sql.
-- Every SELECT prints PASS or FAIL. Wrapped in a rollback.
-- =====================================================================

begin;

-- Fixtures: A+B conversation, one message, one reaction from B.
insert into public.conversations (id, ride_id, participant_one, participant_two, auto_delete_at)
values (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', null,
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222',
  now() + interval '1 day'
)
on conflict (id) do nothing;

insert into public.messages (id, conversation_id, sender_id, body)
values (
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '22222222-2222-2222-2222-222222222222',
  'pickup at 5?'
)
on conflict (id) do nothing;

insert into public.message_reactions (message_id, user_id, emoji)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', '👍')
on conflict do nothing;

-- A (participant) sees B's reaction.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select case when count(*) = 1 then 'PASS' else 'FAIL' end as test_1_participant_sees_reaction,
       count(*) as rows_visible
  from public.message_reactions
 where message_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

-- Outsider sees none.
select set_config('request.jwt.claims',
  '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select case when count(*) = 0 then 'PASS' else 'FAIL' end as test_2_outsider_sees_none,
       count(*) as rows_visible
  from public.message_reactions
 where message_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

reset role;
rollback;
