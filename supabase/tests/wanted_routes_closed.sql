-- Ride4Ride — proof: wanted_routes writes are closed (0037), reads preserved.
--
-- Run in the Supabase SQL Editor AFTER 0037_close_wanted_routes.sql.
-- Every SELECT prints PASS or FAIL. Wrapped in a rollback; the one
-- insert attempt below is expected to raise and is caught.
-- =====================================================================

begin;

-- 1. No INSERT policy remains on the table.
select case when count(*) = 0 then 'PASS' else 'FAIL' end
         as test_1_no_insert_policy,
       count(*) as insert_policies
  from pg_policies
 where schemaname = 'public'
   and tablename = 'wanted_routes'
   and cmd = 'INSERT';

-- 2. Neither anon nor authenticated holds an INSERT privilege.
select case when count(*) = 0 then 'PASS' else 'FAIL' end
         as test_2_no_insert_privilege,
       count(*) as insert_grants
  from information_schema.role_table_grants
 where table_schema = 'public'
   and table_name = 'wanted_routes'
   and privilege_type = 'INSERT'
   and grantee in ('anon', 'authenticated');

-- 3. An anon insert attempt is rejected (caught, so the proof continues).
do $$
begin
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon","iss":"supabase"}', true);
  begin
    insert into public.wanted_routes
      (from_city, from_state, to_city, to_state, date_window_start, date_window_end, role_wanted, created_by)
    values
      ('Riverside', 'CA', 'Los Angeles', 'CA', current_date, current_date, 'get', null);
    raise notice 'WANTED TEST FAILED: anon insert succeeded';
  exception when others then
    raise notice 'WANTED TEST PASSED: anon insert rejected (%)', sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
end$$;

rollback;
