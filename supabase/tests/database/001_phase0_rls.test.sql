-- RLS tests for phase 0 tables (docs/SPEC.md §3, §9.3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- A stranger who belongs to no circle, and a second circle the demo family must not see.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated', 'stranger@test.memind.test', '', '{}', '{"display_name":"Fremde Person"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-0000000000f2', 'authenticated', 'authenticated', 'other.subject@test.memind.test', '', '{}', '{"display_name":"Erika Muster"}', now(), now());
insert into public.circles (id, subject_user_id, subject_name)
values ('00000000-0000-4000-b000-0000000000f2', '00000000-0000-4000-a000-0000000000f2', 'Erika Muster');
insert into public.circle_members (circle_id, user_id, role, joined_at)
values ('00000000-0000-4000-b000-0000000000f2', '00000000-0000-4000-a000-0000000000f2', 'subject', now());
update public.circles set patient_pin_hash = 'hash' where id = '00000000-0000-4000-b000-000000000001';

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- RLS is on for every public table
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'every public table has RLS enabled');

-- profile trigger
select is((select display_name from public.profiles where user_id = '00000000-0000-4000-a000-0000000000f1'),
  'Fremde Person', 'profile is created for new auth users');

-- ---- subject (Peter)
select pg_temp.login('00000000-0000-4000-a000-000000000001');
select is((select count(*)::int from public.circles), 1, 'subject sees own circle only');
select is((select count(*)::int from public.circle_members), 4, 'subject sees all members of own circle');
select is((select count(*)::int from public.profiles), 4, 'subject sees profiles of circle members');
select throws_ok($$ select patient_pin_hash from public.circles $$, '42501', null, 'subject cannot read the PIN hash');
select lives_ok($$ update public.circles set nickname = 'Pit' where id = '00000000-0000-4000-b000-000000000001' $$, 'subject can update own circle');
select throws_ok($$ update public.circles set patient_pin_hash = 'x' $$, '42501', null, 'subject cannot write the PIN hash directly');
select throws_ok($$ insert into public.circle_members (circle_id, user_id, role) values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000f1', 'family') $$,
  '42501', null, 'members cannot be inserted directly');
select is((select count(*)::int from public.my_circles()), 1, 'my_circles returns one circle for subject');

-- ---- family (Julia)
select pg_temp.login('00000000-0000-4000-a000-000000000002');
select is((select count(*)::int from public.circles), 1, 'family sees the circle');
select is((select count(*)::int from public.circle_members), 4, 'family sees members');
select is_empty($$ update public.circles set nickname = 'X' returning id $$, 'family cannot update circle settings');
select is((select role from public.my_circles()), 'family', 'my_circles shows family role');

-- ---- doctor (Dr. Keller)
select pg_temp.login('00000000-0000-4000-a000-000000000004');
select is((select count(*)::int from public.circles), 0, 'doctor cannot read circle settings');
select is((select count(*)::int from public.circle_members), 1, 'doctor sees only own membership');
select is((select count(*)::int from public.profiles), 2, 'doctor sees own profile and, since phase 1, the chosen guardian''s name only');
select is((select subject_name from public.my_circles()), 'Peter Brandt', 'doctor gets the subject name for navigation');
select is((select disease_stage from public.my_circles()), null, 'doctor does not get the disease stage via my_circles');

-- ---- stranger
select pg_temp.login('00000000-0000-4000-a000-0000000000f1');
select is((select count(*)::int from public.circles), 0, 'stranger sees no circles');
select is((select count(*)::int from public.circle_members), 0, 'stranger sees no members');
select is((select count(*)::int from public.profiles), 1, 'stranger sees only own profile');

-- ---- anon
select pg_temp.logout();
set local role anon;
select throws_ok($$ select * from public.circles $$, '42501', null, 'anon cannot read circles');
select throws_ok($$ select public.my_circles() $$, '42501', null, 'anon cannot call my_circles');

select * from finish();
rollback;
