-- Phase 6: medications, appointments, daily summary, notification prefs (§3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated', 'stranger@test.memind.test', '', '{}', '{}', now(), now());

\set peter    '''00000000-0000-4000-a000-000000000001'''
\set julia    '''00000000-0000-4000-a000-000000000002'''
\set doctor   '''00000000-0000-4000-a000-000000000004'''
\set stranger '''00000000-0000-4000-a000-0000000000f1'''
\set circle   '''00000000-0000-4000-b000-000000000001'''

-- a dose that was due two hours ago and never confirmed
select pg_temp.as_admin();
insert into public.medications (id, circle_id, name, times) values
  ('00000000-0000-4000-f000-000000000001', :circle, 'Testtablette', array[((now() - interval '2 hours') at time zone 'Europe/Berlin')::time]);
create temp table d as select ((now() - interval '2 hours') at time zone 'Europe/Berlin')::date as day;
grant select on d to authenticated;

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- family RW
select pg_temp.login(:julia);
select ok((select count(*) from public.medications) >= 3, 'family reads medications');
select lives_ok(format($$ insert into public.appointments (circle_id, title, kind, starts_at) values (%L, 'Spaziergang', 'other', now() + interval '1 day') $$, :circle), 'family adds an appointment');
select lives_ok(format($$ insert into public.medications (circle_id, name, times) values (%L, 'Magnesium', array['12:00'::time]) $$, :circle), 'family adds a medication');
select ok((select count(*) from public.medication_day(:circle, (select day from d))) >= 1, 'medication_day returns the day''s doses');
select is((select count(*)::int from public.medication_day(:circle, (select day from d)) where name = 'Testtablette'), 1, 'and is idempotent (one dose, however often called)');
select is((select state from public.medication_day(:circle, (select day from d)) where name = 'Testtablette'), 'missed', 'unconfirmed after 60 minutes: missed');
select ok((select text from public.daily_summary(:circle, (select day from d))) like '%nicht bestätigt.%', 'the family summary shows a missed medication');
select ok((select text from public.daily_summary(:circle, (select day from d))) not like '%(e)%', 'natural plural forms');
select lives_ok(format($$ select public.set_mood(%L, 'ruhig') $$, :circle), 'family enters the mood');
select throws_ok(format($$ select public.set_mood(%L, 'depressiv') $$, :circle), '23514', null, 'mood only from the fixed list (no clinical terms)');

-- subject (patient mode) confirms
select pg_temp.login(:peter);
select lives_ok($$ select public.confirm_medication((select event_id from public.medication_day('00000000-0000-4000-b000-000000000001', (select day from d)) where name = 'Testtablette')) $$,
  'the person confirms a dose');
select is((select state from public.medication_day(:circle, (select day from d)) where name = 'Testtablette'), 'confirmed', 'confirmed doses are no longer missed');
select is((select person_name from public.next_visit(:circle)), 'Julia Brandt', 'next visit for the patient home');
select throws_ok($$ insert into public.medication_events (circle_id, medication_id, due_at) values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-f000-000000000001', now()) $$,
  '42501', null, 'doses are created only by medication_day');

-- doctor R only (§3)
select pg_temp.login(:doctor);
select ok((select count(*) from public.medications) >= 3, 'doctor reads medications');
select ok((select count(*) from public.appointments) >= 2, 'doctor reads appointments');
select throws_ok(format($$ insert into public.medications (circle_id, name) values (%L, 'X') $$, :circle), '42501', null, 'doctor cannot add medications');
select is((select count(*)::int from public.daily_summaries), 0, 'doctor reads no daily summaries (reports come in phase 9)');
select throws_ok(format($$ select public.confirm_medication((select id from public.medication_events where circle_id = %L limit 1)) $$, :circle), '42501', 'not_allowed', 'doctor cannot confirm doses');

-- stranger and notification prefs
select pg_temp.login(:stranger);
select is((select count(*)::int from public.medications) + (select count(*)::int from public.appointments), 0, 'stranger sees nothing');
select pg_temp.login(:julia);
select lives_ok(format($$ insert into public.notification_prefs (circle_id, user_id, daily_summary) values (%L, %L, false) $$, :circle, :julia), 'family sets own notification prefs');
select throws_ok(format($$ insert into public.notification_prefs (circle_id, user_id) values (%L, %L) $$, :circle, :peter), '42501', null, 'not for someone else');

select * from finish();
rollback;
