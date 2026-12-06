-- Ride4Ride — Phase 35: allow gender edit from settings
-- =====================================================================
-- Signup (0029) added profiles.gender but never granted UPDATE on it —
-- 0017 revoked all column updates then granted (display_name, username),
-- 0020 added (date_of_birth, phone), 0034 revoked (username). Gender was
-- left out, so settings could never save it (pre-0029 null rows would be
-- stuck on the male fallback avatar forever). Grant it; row ownership is
-- unchanged.
-- Replay-safe: IF NOT EXISTS guarded via information_schema check.
-- =====================================================================

do $$
begin
  if not exists (
    select 1
    from information_schema.role_table_grants
    where grantee = 'authenticated'
      and table_schema = 'public'
      and table_name = 'profiles'
      and privilege_type = 'UPDATE'
      and column_name = 'gender'
  ) then
    grant update (gender) on public.profiles to authenticated;
  end if;
end;
$$;
