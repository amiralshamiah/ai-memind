-- PROTOTYP Begleitmodus: who writes and reads the day's protocol.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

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

select pg_temp.login(:peter);
select lives_ok(format($$ insert into public.ambient_segments (circle_id, kind, transcript) values (%L, 'speech', 'Ich gehe in den Garten.') $$, :circle), 'the patient device writes the protocol');
select pg_temp.login(:julia);
select ok((select count(*) from public.ambient_segments) >= 4, 'family reads the protocol');
select throws_ok(format($$ insert into public.ambient_segments (circle_id, kind, transcript) values (%L, 'speech', 'x') $$, :circle), '42501', null, 'family does not write the protocol');
select pg_temp.login(:doctor);
select is((select count(*)::int from public.ambient_segments), 0, 'the doctor sees no protocol');

-- switched off: nothing is written
select pg_temp.as_admin();
update public.patient_settings set ambient_enabled = false where circle_id = :circle;
select pg_temp.login(:peter);
select throws_ok(format($$ insert into public.ambient_segments (circle_id, kind, transcript) values (%L, 'speech', 'x') $$, :circle), '42501', null, 'with the companion switched off nothing is recorded');

-- memories from the protocol
select pg_temp.as_admin();
select lives_ok(format($$ insert into public.memories (circle_id, title, summary, source, trust_tag) values (%L, 'Julia war da', 'Julia war heute da.', 'ambient', 'told') $$, :circle), 'memories may come from the protocol');
select ok(not exists (select 1 from public.audit_log where target_table = 'ambient_segments' and details::text ilike '%Garten%'), 'audit rows carry no transcript');
select pg_temp.login(:julia);
select lives_ok($$ delete from public.ambient_segments where transcript = 'Ich gehe in den Garten.' $$, 'family may delete entries');

select * from finish();
rollback;
