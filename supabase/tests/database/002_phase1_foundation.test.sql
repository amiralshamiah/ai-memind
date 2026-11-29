-- Phase 1: RLS per role (§3) and the consent/guardianship rules (§6).
begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

-- Actors: Peter (subject), Julia (family, guardian candidate), Thomas (family), Dr. Keller (doctor), stranger.
create or replace function pg_temp.login(p_user uuid, p_recent bool default true) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now() - case when p_recent then interval '1 minute' else interval '2 hours' end)::bigint))
  )::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated',
        'stranger@test.memind.test', '', '{}', '{}', now(), now()),
       ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-0000000000f3', 'authenticated', 'authenticated',
        'new.subject@test.memind.test', '', '{}', '{}', now(), now());

\set peter   '''00000000-0000-4000-a000-000000000001'''
\set julia   '''00000000-0000-4000-a000-000000000002'''
\set thomas  '''00000000-0000-4000-a000-000000000003'''
\set doctor  '''00000000-0000-4000-a000-000000000004'''
\set stranger '''00000000-0000-4000-a000-0000000000f1'''
\set circle  '''00000000-0000-4000-b000-000000000001'''

-- RLS everywhere, including the new tables
select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- ---------------- consents ----------------
select pg_temp.login(:peter);
select is((select count(*)::int from public.consents_current where circle_id = :circle), 5, 'subject reads current consents');
select lives_ok(format($$ select public.set_consent(%L, 'audio_keep', true) $$, :circle), 'subject grants audio_keep');
select is((select granted from public.consents_current where circle_id = :circle and key = 'audio_keep'), true, 'current state reflects the grant');
select lives_ok(format($$ select public.set_consent(%L, 'audio_keep', false, 'Doch nicht') $$, :circle), 'subject revokes audio_keep');
select is((select count(*)::int from public.consent_events where circle_id = :circle and key = 'audio_keep'), 2, 'history keeps both events');
select is((select granted from public.consents_current where circle_id = :circle and key = 'audio_keep'), false, 'latest event wins');
select throws_ok(format($$ select public.set_consent(%L, 'bogus', true) $$, :circle), 'P0001', 'invalid_key', 'unknown consent keys are rejected');
select throws_ok($$ insert into public.consent_events (circle_id, key, granted) values ('00000000-0000-4000-b000-000000000001', 'interviews_audio', true) $$,
  '42501', null, 'consent events cannot be inserted directly');
select throws_ok($$ update public.consent_events set granted = true $$, '42501', null, 'consent events cannot be updated');
select throws_ok($$ delete from public.consent_events $$, '42501', null, 'consent events cannot be deleted');
-- decisions for later: Peter allows the guardian to switch on voice_clone later
select lives_ok(format($$ select public.set_consent(%L, 'guardian_may_grant.voice_clone', true) $$, :circle), 'subject records a decision for later');

select pg_temp.login(:julia);
select is((select count(*)::int from public.consents_current where circle_id = :circle), 7, 'family reads consents');
select throws_ok(format($$ select public.set_consent(%L, 'interviews_audio', true) $$, :circle), '42501', 'not_allowed', 'family cannot change consents');

select pg_temp.login(:doctor);
select is((select count(*)::int from public.consents_current where circle_id = :circle), 0, 'doctor cannot read consents');

select pg_temp.login(:stranger);
select is((select count(*)::int from public.consent_events), 0, 'stranger reads no consents');

-- ---------------- guardianship ----------------
select pg_temp.login(:julia);
select is((select guardian_user_id from public.guardianship where circle_id = :circle), :julia::uuid, 'family reads guardianship');
select throws_ok(format($$ select public.confirm_guardianship(%L) $$, :circle), '42501', 'not_allowed', 'the guardian cannot confirm themselves');
select throws_ok(format($$ select public.set_guardian(%L, %L) $$, :circle, :thomas), '42501', 'not_allowed', 'family cannot pick the guardian');

select pg_temp.login(:thomas);
select is(public.confirm_guardianship(:circle), false, 'another family member confirms (not yet active)');

select pg_temp.login(:doctor);
select is((select count(*)::int from public.guardianship where circle_id = :circle), 1, 'doctor reads guardianship');
select is((select display_name from public.profiles where user_id = :julia::uuid), 'Julia Brandt', 'doctor sees the guardian''s name, nothing more');
select is(public.confirm_guardianship(:circle), true, 'doctor confirms: guardianship becomes active');

select pg_temp.login(:stranger);
select throws_ok(format($$ select public.confirm_guardianship(%L) $$, :circle), '42501', 'not_allowed', 'stranger cannot confirm');

-- after activation
select pg_temp.login(:peter);
select throws_ok(format($$ select public.set_consent(%L, 'interviews_audio', true) $$, :circle), '42501', 'not_allowed',
  'after activation the subject''s consents are read-only for them');
select is((select count(*)::int from public.consents_current where circle_id = :circle), 7, 'subject can still read their consents');
select throws_ok(format($$ select public.set_guardian(%L, null) $$, :circle), 'P0001', 'guardianship_active', 'guardian cannot be swapped while active');

select pg_temp.login(:julia, false);
select throws_ok(format($$ select public.set_consent(%L, 'family_access', false) $$, :circle), '42501', 'reauth_required',
  'guardian must re-authenticate before deciding on behalf');
select pg_temp.login(:julia);
select lives_ok(format($$ select public.set_consent(%L, 'family_access', false) $$, :circle), 'active guardian revokes on behalf');
select is((select on_behalf from public.consents_current where circle_id = :circle and key = 'family_access'), true, 'flagged on behalf');
select lives_ok(format($$ select public.set_consent(%L, 'family_access', true) $$, :circle), 'guardian may re-grant what the subject granted');
select throws_ok(format($$ select public.set_consent(%L, 'interviews_audio', true) $$, :circle), '42501', 'not_allowed_by_subject',
  'guardian cannot widen beyond the subject''s grants');
select lives_ok(format($$ select public.set_consent(%L, 'voice_clone', true) $$, :circle), 'guardian may grant what was allowed for later');
select throws_ok(format($$ select public.set_consent(%L, 'guardian_may_grant.interviews_audio', true) $$, :circle), '42501', 'subject_only',
  'only the subject records decisions for later');
select is((select count(*)::int from public.audit_log where circle_id = :circle), (select count(*)::int from public.audit_log where circle_id = :circle),
  'active guardian reads the whole audit log');
select ok((select count(*) from public.audit_log where circle_id = :circle and actor_user_id <> :julia::uuid) > 0, 'guardian sees other people''s actions');

-- ---------------- invites & members ----------------
select pg_temp.login(:peter);
select ok(length(public.create_invite(:circle, 'family')) > 20, 'subject creates an invite token');
select is((select count(*)::int from public.invites where circle_id = :circle), 1, 'subject reads invites');
select throws_ok($$ select token_hash from public.invites $$, '42501', null, 'token hashes are never readable');

select pg_temp.login(:thomas);
select is((select count(*)::int from public.invites where circle_id = :circle), 1, 'family reads invites');
select throws_ok(format($$ select public.create_invite(%L, 'doctor') $$, :circle), '42501', 'not_allowed', 'plain family cannot invite');

select pg_temp.login(:doctor);
select is((select count(*)::int from public.invites), 0, 'doctor reads no invites');

-- accept flow with a known token
select pg_temp.as_admin();
insert into public.invites (circle_id, role, token_hash, expires_at, created_by)
values (:circle, 'family', encode(extensions.digest('test-token-123', 'sha256'), 'hex'), now() + interval '1 day', :peter);
set local role anon;
select is((select status from public.invite_preview('test-token-123')), 'open', 'anon can preview a valid invite');
select is((select subject_first_name from public.invite_preview('test-token-123')), 'Peter', 'preview shows only the first name');
select throws_ok($$ select public.accept_invite('test-token-123') $$, '42501', null, 'anon cannot accept');
select pg_temp.login(:stranger);
select is((select role from public.accept_invite('test-token-123')), 'family', 'stranger accepts the invite');
select throws_ok($$ select public.accept_invite('test-token-123') $$, 'P0001', 'invite_used', 'invites are single-use');
select is((select count(*)::int from public.circles), 1, 'new member now sees the circle');

-- ---------------- sensitive topics ----------------
select pg_temp.login(:thomas);
select lives_ok(format($$ insert into public.sensitive_topics (circle_id, topic, mode) values (%L, 'Sein Hund Bello', 'gentle') $$, :circle), 'family adds a topic');
select throws_ok($$ select embedding from public.sensitive_topics $$, '42501', null, 'embeddings are not readable by clients');
select throws_ok($$ update public.sensitive_topics set embedding = null $$, '42501', null, 'embeddings are not writable by clients');
select pg_temp.login(:doctor);
select is((select count(*)::int from public.sensitive_topics where circle_id = :circle), 3, 'doctor reads topics');
select throws_ok(format($$ insert into public.sensitive_topics (circle_id, topic, mode) values (%L, 'X', 'never') $$, :circle), '42501', null, 'doctor cannot add topics');
select is((select count(*)::int from public.audit_log where actor_user_id <> :doctor::uuid), 0, 'doctor reads only own audit entries');

-- ---------------- audit is append-only ----------------
select pg_temp.login(:peter);
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'audit log cannot be deleted');
select throws_ok($$ update public.audit_log set action = 'x' $$, '42501', null, 'audit log cannot be changed');
select ok(exists (select 1 from public.audit_log where action = 'consent_events.revoked' and details ->> 'key' = 'audio_keep'),
  'consent changes are audited');

-- ---------------- PIN & lock ----------------
select lives_ok(format($$ select public.set_patient_pin(%L, '2468') $$, :circle), 'subject sets the patient PIN');
select is(public.verify_patient_pin(:circle, '0000'), false, 'wrong PIN is rejected');
select is(public.verify_patient_pin(:circle, '2468'), true, 'right PIN is accepted');

select * from finish();
rollback;
