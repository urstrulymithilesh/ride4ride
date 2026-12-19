-- Ride4Ride — proof: conversation nicknames are owner-only (0049).
--
-- Run in the Supabase SQL Editor AFTER 0049_conversation_nicknames.sql.
-- Every SELECT prints PASS or FAIL. Wrapped in a rollback.
-- =====================================================================

begin;

insert into public.conversations (id, ride_id, participant_one, participant_two, auto_delete_at)
values (
  '11111111-1111-1111-1111-111111111111', null,
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  now() + interval '1 day'
)
on conflict (id) do nothing;

insert into public.conversation_nicknames (conversation_id, user_id, nickname)
values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sam the driver')
on conflict (conversation_id, user_id) do nothing;

-- A sees own nickname; B sees none of A's.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
select case when count(*) = 1 and max(nickname) = 'Sam the driver'
            then 'PASS' else 'FAIL' end
         as test_1_owner_sees_nickname,
       count(*) as rows_visible
  from public.conversation_nicknames;

select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
select case when count(*) = 0 then 'PASS' else 'FAIL' end as test_2_peer_sees_none,
       count(*) as rows_visible
  from public.conversation_nicknames;

reset role;
rollback;
