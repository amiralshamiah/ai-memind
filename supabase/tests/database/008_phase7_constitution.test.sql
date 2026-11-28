-- Phase 7: personality constitution (§3, §8.4).
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create or replace function pg_temp.login(p_user uuid, p_fresh bool default false) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', case when p_fresh then json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now() - interval '2 hours')::bigint)) end)::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated', 'stranger@test.memind.test', '', '{}', '{}', now(), now());

\set peter    '''00000000-0000-4000-a000-000000000001'''
\set julia    '''00000000-0000-4000-a000-000000000002'''
\set thomas   '''00000000-0000-4000-a000-000000000003'''
\set doctor   '''00000000-0000-4000-a000-000000000004'''
\set stranger '''00000000-0000-4000-a000-0000000000f1'''
\set circle   '''00000000-0000-4000-b000-000000000001'''
\set witz     '''00000000-0000-4000-e000-000000000002'''

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- server proposals (service role)
select pg_temp.as_admin();
insert into public.constitution_rules (id, circle_id, text, evidence_memory_ids) values
  ('00000000-0000-4000-9000-000000000001', :circle, 'Testregel vorgeschlagen', array[:witz::uuid]);
select throws_ok(format($$ insert into public.constitution_rules (circle_id, text, evidence_memory_ids) values (%L, 'Fremder Beleg', array[gen_random_uuid()]) $$, :circle),
  '23514', 'evidence_not_in_circle', 'evidence must be memories of the same circle');

-- reads (§3): subject and family read, doctor and strangers do not
select pg_temp.login(:peter);
select ok((select count(*) from public.constitution_rules) >= 6, 'subject reads the constitution');
select pg_temp.login(:julia);
select ok((select count(*) from public.constitution_rules) >= 6, 'family reads the constitution');
select pg_temp.login(:doctor);
select is((select count(*)::int from public.constitution_rules), 0, 'doctor does not read the constitution');
select pg_temp.login(:stranger);
select is((select count(*)::int from public.constitution_rules), 0, 'strangers do not read the constitution');

-- writes: no direct inserts or updates for anyone
select pg_temp.login(:peter);
select throws_ok(format($$ insert into public.constitution_rules (circle_id, text) values (%L, 'direkt') $$, :circle), '42501', null, 'no direct insert, even for the subject');
select throws_ok($$ update public.constitution_rules set status = 'confirmed' $$, '42501', null, 'no direct update');

-- only the subject (or the active guardian) decides
select pg_temp.login(:julia, true);
select throws_ok($$ select public.review_constitution_rule('00000000-0000-4000-9000-000000000001', 'confirmed') $$, '42501', 'not_allowed', 'family cannot confirm');
select pg_temp.login(:doctor, true);
select throws_ok($$ select public.review_constitution_rule('00000000-0000-4000-9000-000000000001', 'confirmed') $$, '42501', 'not_allowed', 'doctor cannot confirm');
select pg_temp.login(:peter);
select lives_ok($$ select public.review_constitution_rule('00000000-0000-4000-9000-000000000001', 'not_always', 'Nur bei Fremden') $$, 'subject marks a rule "not always" with a note');
select is((select note from public.constitution_rules where id = '00000000-0000-4000-9000-000000000001'), 'Nur bei Fremden', 'the note is kept');
select lives_ok($$ select public.review_constitution_rule('00000000-0000-4000-9000-000000000001', 'proposed') $$, 'and can put it back on the list');
select is((select reviewed_at from public.constitution_rules where id = '00000000-0000-4000-9000-000000000001'), null, 'back to proposed clears the decision');
select throws_ok($$ select public.review_constitution_rule('00000000-0000-4000-9000-000000000001', 'vielleicht') $$, '22023', 'invalid_status', 'unknown status is refused');

-- active guardian: flagged, and only with a fresh sign-in
select pg_temp.as_admin();
update public.guardianship set active = true, activated_at = now() where circle_id = :circle;
select pg_temp.login(:julia);
select throws_ok($$ select public.review_constitution_rule('00000000-0000-4000-9000-000000000001', 'confirmed') $$, '42501', 'reauth_required', 'guardian needs a fresh sign-in');
select pg_temp.login(:julia, true);
select lives_ok($$ select public.review_constitution_rule('00000000-0000-4000-9000-000000000001', 'confirmed') $$, 'active guardian confirms after a fresh sign-in');
select ok((select on_behalf from public.constitution_rules where id = '00000000-0000-4000-9000-000000000001'), 'flagged "on behalf"');
select pg_temp.as_admin();
update public.guardianship set active = false, activated_at = null where circle_id = :circle;

-- the subject's own rule
select pg_temp.login(:peter);
select lives_ok(format($$ select public.add_constitution_rule(%L, 'Trinkt den Kaffee schwarz.') $$, :circle), 'subject adds a rule in own words');
select throws_ok(format($$ select public.add_constitution_rule(%L, '  trinkt den kaffee schwarz.  ') $$, :circle), '23505', 'duplicate_rule', 'no duplicates');

-- Done when (§12 phase 7): the twin only uses confirmed rules.
select pg_temp.login(:peter);
select is((select count(*)::int from public.twin_constitution(:circle) t
           join public.constitution_rules r on r.id = t.id where r.status <> 'confirmed'), 0, 'the twin gets confirmed rules only');
select ok(not exists (select 1 from public.twin_constitution(:circle) where text in ('Mag keine großen Feiern.', 'Spricht über Sorgen lieber mit niemandem.', 'Hilft anderen gern, ohne etwas dafür zu wollen.')),
  'rejected, "not always" and proposed rules never reach the twin');

-- audit without content; deleting a memory removes it from the evidence
select pg_temp.as_admin();
select ok(not exists (select 1 from public.audit_log where target_table = 'constitution_rules' and details::text like '%Kaffee%'), 'audit rows carry no rule text');
delete from public.memories where id = :witz;
select ok(not exists (select 1 from public.constitution_rules where :witz::uuid = any (evidence_memory_ids)), 'a deleted memory disappears from the evidence');

select * from finish();
rollback;
