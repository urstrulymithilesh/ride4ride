-- Ride4Ride — Phase 36: peer read receipts ("Seen")
-- =====================================================================
-- conversation_reads (0030) is own-rows-only for writes, which keeps
-- the unread badge private. Read receipts need exactly one new read:
-- each participant may see the OTHER participant's read mark in a
-- conversation they belong to. The row carries only conversation_id,
-- user_id and last_read_at -- no message content, no addresses -- so
-- this widening stays inside TODOS.md P-1 (participants only).
--
-- Realtime: conversation_reads joins the publication so an open
-- thread learns live when the peer has opened it (their upsert in
-- chat/[id]/page.tsx). RLS still applies to postgres_changes.
--
-- Idempotent: policy drop+create, publication add guarded.
-- =====================================================================

drop policy if exists "reads: participants can read peer" on public.conversation_reads;
create policy "reads: participants can read peer"
  on public.conversation_reads
  for select
  to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_reads.conversation_id
        and (select auth.uid()) in (c.participant_one, c.participant_two)
    )
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'conversation_reads'
  ) then
    alter publication supabase_realtime add table public.conversation_reads;
  end if;
end$$;
