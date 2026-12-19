-- Ride4Ride — proof: message replies schema (0038).
--
-- Run in the Supabase SQL Editor AFTER 0038_message_replies.sql.
-- Every SELECT prints PASS or FAIL. Read-only.
-- =====================================================================

select case when count(*) = 1 then 'PASS' else 'FAIL' end
         as test_1_reply_to_id_column_exists
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'messages'
   and column_name = 'reply_to_id';

select case when count(*) >= 1 then 'PASS' else 'FAIL' end
         as test_2_reply_fk_exists
  from information_schema.table_constraints
 where table_schema = 'public'
   and table_name = 'messages'
   and constraint_name in (
     select tc.constraint_name
       from information_schema.table_constraints tc
       join information_schema.key_column_usage kcu
         on kcu.constraint_name = tc.constraint_name
        and kcu.table_schema = tc.table_schema
      where tc.table_schema = 'public'
        and tc.table_name = 'messages'
        and tc.constraint_type = 'FOREIGN KEY'
        and kcu.column_name = 'reply_to_id'
   );
