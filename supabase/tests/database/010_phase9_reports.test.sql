-- Phase 9: reports and doctor notes; the doctor sees no memory content (§3, §9.3, §10).
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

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

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- Done when: the doctor sees no memory content
select pg_temp.login(:doctor);
select is((select count(*)::int from public.memories), 0, 'doctor: no memories');
select is((select count(*)::int from public.memory_people), 0, 'doctor: no memory links');
select is((select count(*)::int from public.self_messages), 0, 'doctor: no self-messages');
select is((select count(*)::int from public.interviews), 0, 'doctor: no interviews');
select is((select count(*)::int from public.interview_turns), 0, 'doctor: no transcripts');
select is((select count(*)::int from public.hint_requests), 0, 'doctor: no hint questions');
select is((select count(*)::int from public.review_queue), 0, 'doctor: no review queue');
select is((select count(*)::int from public.close_people), 0, 'doctor: no close people');
select is((select count(*)::int from public.constitution_rules), 0, 'doctor: no constitution');
select is((select count(*)::int from public.daily_summaries), 0, 'doctor: no daily summaries');
select is((select count(*)::int from public.search_memories(:circle, 'Hochzeit')), 0, 'doctor: memory search finds nothing');

-- reports: counts only
select ok((select count(*) from public.ensure_reports(:circle)) = 7, 'doctor opens the reports (4 weeks, 3 months)');
select is((select count(*)::int from public.reports r, jsonb_object_keys(r.data) k
           where k not in ('days', 'days_with_use', 'hints', 'interviews', 'new_memories', 'visits', 'doctor_appointments', 'medications')), 0,
          'report data has only the fixed count keys');
select ok(not exists (select 1 from public.reports r where r.data::text ~* '[a-zäöüß]{3,}\s' or r.data::text ilike '%Hochzeit%' or r.data::text ilike '%Demo-Frage%'),
          'report data contains no text from memories or questions');
select ok((select (data -> 'hints' ->> 'question')::int from public.reports where period = 'month' order by period_start desc limit 1) >= 1
          or (select count(*) from public.reports where (data -> 'hints' ->> 'question')::int >= 1) > 0, 'reports count the use');
select throws_ok($$ select pdf_path from public.reports $$, '42501', null, 'pdf_path is not readable by clients');

-- notes
select lives_ok(format($$ insert into public.doctor_notes (circle_id, report_id, text)
  select %L, id, 'Beim Termin besprochen.' from public.reports where period = 'week' order by period_start desc limit 1 $$, :circle), 'doctor writes a note');
select is((select count(*)::int from public.doctor_notes), 1, 'doctor reads own note');
select pg_temp.login(:julia);
select is((select count(*)::int from public.doctor_notes), 0, 'family (not active guardian) does not read doctor notes');
select ok((select count(*) from public.reports) >= 7, 'family reads the reports');
select throws_ok(format($$ insert into public.doctor_notes (circle_id, report_id, text) select %L, id, 'x' from public.reports limit 1 $$, :circle),
  '42501', null, 'family cannot write doctor notes');
select pg_temp.login(:peter);
select is((select count(*)::int from public.doctor_notes), 1, 'the subject reads notes about their reports');

-- without doctor_reports the doctor sees nothing
select public.set_consent(:circle, 'doctor_reports', false);
select pg_temp.login(:doctor);
select is((select count(*)::int from public.reports), 0, 'no reports for the doctor after revoking doctor_reports');
select throws_ok(format($$ select public.ensure_reports(%L) $$, :circle), '42501', 'consent_required', 'and no new ones');

select pg_temp.as_admin();
select ok(not exists (select 1 from public.audit_log where target_table = 'doctor_notes' and details::text ilike '%besprochen%'), 'audit rows carry no note text');

select * from finish();
rollback;
