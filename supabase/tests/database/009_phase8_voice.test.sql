-- Phase 8: voice profile (§3, §6.1).
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

\set peter  '''00000000-0000-4000-a000-000000000001'''
\set julia  '''00000000-0000-4000-a000-000000000002'''
\set thomas '''00000000-0000-4000-a000-000000000003'''
\set doctor '''00000000-0000-4000-a000-000000000004'''
\set circle '''00000000-0000-4000-b000-000000000001'''

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- the server clones (service role) after the subject granted voice_clone
select pg_temp.login(:peter);
select public.set_consent(:circle, 'voice_clone', true);
select pg_temp.as_admin();
insert into public.voice_profiles (circle_id, provider, provider_voice_id) values (:circle, 'mock', 'mock_test_voice');

-- reads (§3): subject and active guardian; family, doctor not
select pg_temp.login(:peter);
select is((select count(*)::int from public.voice_profiles), 1, 'subject reads the voice profile');
select throws_ok($$ select provider_voice_id from public.voice_profiles $$, '42501', null, 'the provider voice id is not readable by clients');
select pg_temp.login(:julia);
select is((select count(*)::int from public.voice_profiles), 0, 'family (guardian not active) does not read it');
select pg_temp.login(:doctor);
select is((select count(*)::int from public.voice_profiles), 0, 'doctor does not read it');
select pg_temp.login(:peter);
select throws_ok(format($$ insert into public.voice_profiles (circle_id) values (%L) $$, :circle), '42501', null, 'no client inserts');

-- "Bin das ich?" and approval
select lives_ok(format($$ select public.voice_game_answer(%L, true) $$, :circle), 'subject answers the game');
select is((select game_yes from public.voice_profiles), 1, 'the answer is counted');
select is(public.voice_usable(:circle), false, 'not usable before the subject approves');
select lives_ok(format($$ select public.set_voice_approval(%L, true) $$, :circle), 'subject approves the voice');
select is(public.voice_usable(:circle), true, 'usable: consent + ready + approved');
select pg_temp.login(:julia);
select throws_ok(format($$ select public.set_voice_approval(%L, true) $$, :circle), '42501', 'subject_only', 'nobody else approves a voice');
select throws_ok(format($$ select public.voice_game_answer(%L, false) $$, :circle), '42501', 'not_allowed', 'family does not play the game for the subject');

-- revoking voice_clone stops use at once and marks the voice for deletion at the provider (§6.1)
select pg_temp.login(:peter);
select public.set_consent(:circle, 'voice_clone', false);
select is((select status from public.voice_profiles), 'deleting', 'revoking marks the voice for deletion');
select is((select approved_at from public.voice_profiles), null, 'and withdraws the approval');
select is(public.voice_usable(:circle), false, 'the voice is never used again');

select pg_temp.as_admin();
select ok(not exists (select 1 from public.audit_log where target_table = 'voice_profiles' and details::text like '%mock_test_voice%'), 'audit rows carry no provider voice id');

select * from finish();
rollback;
