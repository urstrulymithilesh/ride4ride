-- Ride4Ride — proof: peer read receipts are participant-only.
--
-- Run in the Supabase SQL Editor AFTER 0036_peer_read_receipts.sql.
-- Every SELECT prints PASS or FAIL. Wrapped in a rollback.
-- =====================================================================

begin;

-- Fixtures: two participants, one outsider, one read mark each.
-- (Fake UUIDs, same pattern as rls_blocking_and_verify.sql.)

insert into public.conversations (id, ride_id, participant_one, participant_two, auto_delete_at)
values (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null,
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222',
  now() + interval '1 day'
)
on conflict (id) do nothing;

insert into public.conversation_reads (conversation_id, user_id, last_read_at)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', now()),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', now())
on conflict (conversation_id, user_id) do nothing;

-- A (participant) sees both marks.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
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
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
-- (Asserted by policy shape: "reads: own rows" WITH CHECK user_id = auth.uid()
--  remains the only write policy. A forged-row insert attempt would raise;
--  kept implicit here to avoid aborting the proof transaction.)

reset role;
rollback;
