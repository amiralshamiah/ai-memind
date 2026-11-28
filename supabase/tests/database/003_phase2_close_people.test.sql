-- Phase 2: close people — RLS per role (§3) and the consent rules (§6.2).
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated',
        'stranger@test.memind.test', '', '{}', '{}', now(), now());

\set peter    '''00000000-0000-4000-a000-000000000001'''
\set julia    '''00000000-0000-4000-a000-000000000002'''
\set doctor   '''00000000-0000-4000-a000-000000000004'''
\set stranger '''00000000-0000-4000-a000-0000000000f1'''
\set circle   '''00000000-0000-4000-b000-000000000001'''
\set anna     '''00000000-0000-4000-c000-000000000001'''
\set lena     '''00000000-0000-4000-c000-000000000004'''
\set michael  '''00000000-0000-4000-c000-000000000005'''
\set ayse     '''00000000-0000-4000-c000-000000000006'''

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- ---------------- RLS ----------------
select pg_temp.login(:peter);
select is((select count(*)::int from public.close_people), 6, 'subject reads all close people');
select pg_temp.login(:julia);
select is((select count(*)::int from public.close_people), 6, 'family reads all close people');
select lives_ok(format($$ insert into public.close_people (circle_id, name, relation, relation_group) values (%L, 'Karl Huber', 'Kollege', 'friends') $$, :circle),
  'family adds a person');
select pg_temp.login(:doctor);
select is((select count(*)::int from public.close_people), 0, 'doctor reads no close people');
select throws_ok(format($$ insert into public.close_people (circle_id, name) values (%L, 'X') $$, :circle), '42501', null, 'doctor cannot add people');
select pg_temp.login(:stranger);
select is((select count(*)::int from public.close_people), 0, 'stranger reads nothing');
set local role anon;
select throws_ok($$ select * from public.close_people $$, '42501', null, 'anon cannot read close people');

-- ---------------- consent state is server-only ----------------
select pg_temp.login(:julia);
select throws_ok(format($$ update public.close_people set consent_status = 'granted' where id = %L $$, :michael), '42501', null,
  'clients cannot set consent_status');
select throws_ok($$ select consent_token_hash from public.close_people $$, '42501', null, 'token hashes are not readable');
select throws_ok(format($$ insert into public.close_people (circle_id, name, consent_status) values (%L, 'Y', 'granted') $$, :circle), '42501', null,
  'a person cannot be inserted as already consenting');
select throws_ok(format($$ update public.close_people set photo_path = 'elsewhere/x.jpg' where id = %L $$, :michael), 'P0001', 'invalid_photo_path',
  'photos only under the person''s own folder');
select throws_ok(format($$ update public.close_people set photo_path = %L where id = %L $$, :circle || '/people/' || :ayse || '/a.jpg', :ayse), 'P0001', 'declined_no_photo',
  'a declined person''s photo cannot be stored');

-- ---------------- late people need no consent ----------------
select is((select consent_status from public.close_people where id = :anna), 'not_required', 'deceased people need no consent');
select throws_ok(format($$ select public.create_person_consent_link(%L) $$, :anna), 'P0001', 'not_required', 'no consent link for a late person');

-- ---------------- links and decisions ----------------
select ok(length(public.create_person_consent_link(:michael)) > 20, 'family creates a consent link');
select pg_temp.as_admin();
update public.close_people set consent_token_hash = encode(extensions.digest('michael-token', 'sha256'), 'hex'),
  consent_token_expires_at = now() + interval '30 days', photo_path = :circle || '/people/' || :michael || '/m.jpg' where id = :michael;
update public.close_people set consent_token_hash = encode(extensions.digest('lena-token', 'sha256'), 'hex'),
  consent_token_expires_at = now() + interval '30 days' where id = :lena;
set local role anon;
select is((select person_first_name from public.person_consent_preview('michael-token')), 'Michael', 'anon preview: first name only');
select is((select is_minor from public.person_consent_preview('lena-token')), true, 'preview tells the page a parent decides');
select throws_ok($$ select * from public.apply_person_consent('michael-token', true, null) $$, '42501', null, 'only the server applies decisions');

select pg_temp.as_admin();
set local role service_role;
select is((select photo_path from public.apply_person_consent('michael-token', false, null)), :circle || '/people/' || :michael || '/m.jpg',
  'declining returns the photo path for deletion');
select pg_temp.as_admin();
select is((select consent_status from public.close_people where id = :michael), 'declined', 'decline recorded');
select is((select photo_path from public.close_people where id = :michael), null, 'declined person has no photo');
set local role service_role;
select throws_ok($$ select * from public.apply_person_consent('michael-token', true, null) $$, 'P0001', 'link_not_found', 'links are single-use');
select throws_ok($$ select * from public.apply_person_consent('lena-token', true, '') $$, 'P0001', 'guardian_name_required',
  'a minor''s consent needs the deciding parent''s name');
select lives_ok($$ select * from public.apply_person_consent('lena-token', true, 'Julia Brandt') $$, 'parent grants for the minor');

-- ---------------- patient mode sees only granted / not required ----------------
select pg_temp.login(:peter);
select is((select array_agg(name order by name) from public.patient_people(:circle)),
  array['Anna Brandt', 'Julia Brandt', 'Lena Brandt', 'Thomas Brandt'],
  'patient_people: never pending or declined people');
select pg_temp.login(:julia);
select is((select count(*)::int from public.patient_people(:circle)), 0, 'patient_people is only for the person''s own device');
select pg_temp.as_admin();
select ok(exists (select 1 from public.audit_log where action = 'close_people.consent_declined' and details ->> 'consent_status' = 'declined'),
  'consent decisions are audited without names');

select * from finish();
rollback;
