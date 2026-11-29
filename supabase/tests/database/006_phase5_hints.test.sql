-- Phase 5: hint requests, review queue, patient settings (§3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

\set peter  '''00000000-0000-4000-a000-000000000001'''
\set julia  '''00000000-0000-4000-a000-000000000002'''
\set doctor '''00000000-0000-4000-a000-000000000004'''
\set circle '''00000000-0000-4000-b000-000000000001'''

select pg_temp.as_admin();
insert into public.hint_requests (circle_id, kind, question_text, level, max_level, steps, status)
values (:circle, 'question', 'Wer saß neben mir?', 1, 5, '[{"level":1,"text":"Das war in deiner Schulzeit.","item_ids":["x"]},{"level":5,"text":"Michael","item_ids":["x"]}]', 'open');
insert into public.review_queue (circle_id, memory_id, due_at, interval_days)
select :circle, id, now(), 1 from public.memories where circle_id = :circle limit 1;

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

select pg_temp.login(:peter);
select ok((select count(*)::int from public.hint_requests where question_text = 'Wer saß neben mir?') = 1, 'subject reads hint requests');
select throws_ok($$ select steps from public.hint_requests $$, '42501', null, 'the full ladder is never readable by clients');
select throws_ok(format($$ insert into public.hint_requests (circle_id, kind, status) values (%L, 'question', 'open') $$, :circle), '42501', null,
  'hint requests are written only by the hints function');
select is((select count(*)::int from public.review_queue), 1, 'subject reads the review queue');
select throws_ok($$ delete from public.review_queue $$, '42501', null, 'the review queue is server-managed');

select pg_temp.login(:julia);
select ok(exists (select 1 from public.hint_requests where question_text = 'Wer saß neben mir?'), 'family reads hint requests (§3)');
select lives_ok(format($$ update public.patient_settings set hint_wait_seconds = 12 where circle_id = %L $$, :circle), 'family sets the wait time');
select throws_ok(format($$ update public.patient_settings set hint_wait_seconds = 30 where circle_id = %L $$, :circle), '23514', null, 'wait time stays between 5 and 20 s');

select pg_temp.login(:doctor);
select is((select count(*)::int from public.hint_requests), 0, 'doctor reads no hint requests');
select is((select count(*)::int from public.review_queue), 0, 'doctor reads no review queue');
select is_empty(format($$ update public.patient_settings set hint_wait_seconds = 6 where circle_id = %L returning circle_id $$, :circle), 'doctor cannot change patient settings');

select pg_temp.as_admin();
select ok(public.memory_strength(0, 0, now() - interval '60 days', now()) < 0.2, 'memory_strength follows §7.2 (weak and old → below 0.2)');

select * from finish();
rollback;
