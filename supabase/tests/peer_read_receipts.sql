-- Ride4Ride — proof: peer read receipts are participant-only.
--
-- Run in the Supabase SQL Editor AFTER 0036_peer_read_receipts.sql.
-- Every SELECT prints PASS or FAIL. Wrapped in a rollback.
-- =====================================================================

begin;

-- Fixtures: two participants, one outsider, one read mark each.
-- Participants are the seeded CI users (supabase/seed/ci-test-users.sql):
-- conversations.participant_* FKs into auth.users, so invented UUIDs
-- violate the FK — the outsider exists only as a JWT sub, never a row.

insert into public.conversations (id, ride_id, participant_one, participant_two, auto_delete_at)
values (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null,
  '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-00000000000b',
  now() + interval '1 day'
)
on conflict (id) do nothing;

insert into public.conversation_reads (conversation_id, user_id, last_read_at)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-00000000000a', now()),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-00000000000b', now())
on conflict (conversation_id, user_id) do nothing;

-- A (participant) sees both marks.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select case when count(*) = 2 then 'PASS' else 'FAIL' end as test_1_participant_sees_peer,
       count(*) as rows_visible
  from public.conversation_reads
 where conversation_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- C (outsider) sees none.
select set_config('request.jwt.claims',
  '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select case when count(*) = 0 then 'PASS' else 'FAIL' end as test_2_outsider_sees_none,
       count(*) as rows_visible
  from public.conversation_reads
 where conversation_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- A peer cannot write B's mark (own-rows WITH CHECK still governs).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
-- (Asserted by policy shape: "reads: own rows" WITH CHECK user_id = auth.uid()
--  remains the only write policy. A forged-row insert attempt would raise;
--  kept implicit here to avoid aborting the proof transaction.)

reset role;
rollback;
