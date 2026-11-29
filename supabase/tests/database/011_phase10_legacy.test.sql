-- Phase 10: sealed messages and the after-death flow (§3, §12 phase 10).
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

create or replace function pg_temp.login(p_user uuid, p_fresh bool default false) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp', 'timestamp',
      extract(epoch from now() - case when p_fresh then interval '0' else interval '2 hours' end)::bigint)))::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

\set peter  '''00000000-0000-4000-a000-000000000001'''
\set julia  '''00000000-0000-4000-a000-000000000002'''
\set thomas '''00000000-0000-4000-a000-000000000003'''
\set doctor '''00000000-0000-4000-a000-000000000004'''
\set circle '''00000000-0000-4000-b000-000000000001'''
\set past   '''00000000-0000-4000-5000-000000000001'''
\set future '''00000000-0000-4000-5000-000000000002'''
\set occ    '''00000000-0000-4000-5000-000000000003'''
\set death  '''00000000-0000-4000-5000-000000000004'''

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- Done when: sealed messages are unreadable before their date (RLS)
select pg_temp.login(:julia);
select is((select count(*)::int from public.sealed_messages where id = :future), 0, 'recipient cannot read a message before its date');
select is((select count(*)::int from public.sealed_messages where id = :past), 1, 'recipient reads it once the date has come');
select is((select count(*)::int from public.sealed_messages where id = :death), 0, 'after-death message stays sealed while the person lives');
select is((select count(*)::int from public.sealed_messages where id = :occ), 0, 'someone else''s message is never visible');
select pg_temp.login(:thomas);
select is((select count(*)::int from public.sealed_messages where id = :occ), 0, 'occasion message sealed until released');
select is((select count(*)::int from public.sealed_messages where id = :past), 0, 'a message for Julia is not readable by Thomas');
select is((select count(*)::int from public.sealed_message_list(:circle)), 0, 'family (not the guardian) does not even learn that messages exist');
select pg_temp.login(:doctor);
select is((select count(*)::int from public.sealed_messages), 0, 'doctor reads no sealed messages');
select is((select count(*)::int from public.legacy_wills), 0, 'doctor does not read the will');
select pg_temp.login(:peter);
select is((select count(*)::int from public.sealed_messages), 4, 'the author reads all own messages');
select throws_ok(format($$ update public.sealed_messages set released_at = now() where id = %L $$, :occ), '42501', null, 'nobody releases by writing the column');

-- the date moves into the past: now readable (as the clock would do it)
select pg_temp.as_admin();
update public.sealed_messages set open_on = current_date - 1 where id = :future;
select pg_temp.login(:julia);
select is((select count(*)::int from public.sealed_messages where id = :future), 1, 'the same message opens on its date');
select lives_ok(format($$ select public.open_sealed_message(%L) $$, :future), 'recipient opens it');
select isnt((select opened_at from public.sealed_messages where id = :future), null, 'opening is recorded');

-- occasion: only the subject or the designated guardian releases
select pg_temp.login(:thomas);
select throws_ok(format($$ select public.release_sealed_message(%L) $$, :occ), '42501', 'not_allowed', 'the recipient cannot release it himself');
select pg_temp.login(:julia);
select is((select count(*)::int from public.sealed_message_list(:circle)), 4, 'the designated guardian sees the list (titles, no content)');
select pg_temp.as_admin();
select pg_temp.login(:julia);
select ok(public.is_designated_guardian(:circle), 'Julia is the designated guardian');

-- will: subject only, fresh sign-in
select pg_temp.login(:peter);
select throws_ok(format($$ select public.save_will(%L, 'archive', '{}', 12) $$, :circle), '42501', 'reauth_required', 'the will needs a fresh sign-in');
select pg_temp.login(:julia, true);
select throws_ok(format($$ select public.save_will(%L, 'delete', '{}', 12) $$, :circle), '42501', 'subject_only', 'nobody else writes the will');

-- Done when: guardian-triggered "after death" flow with two confirmations
select pg_temp.login(:thomas, true);
select throws_ok(format($$ select public.report_death(%L, current_date) $$, :circle), '42501', 'guardian_only', 'only the designated guardian reports a death');
select pg_temp.login(:julia);
select throws_ok(format($$ select public.report_death(%L, current_date) $$, :circle), '42501', 'reauth_required', 'and only after a fresh sign-in');
select pg_temp.login(:julia, true);
select lives_ok(format($$ select public.report_death(%L, current_date) $$, :circle), 'guardian reports the death');
select throws_ok(format($$ select public.confirm_death(%L) $$, :circle), '42501', 'not_allowed', 'the reporter cannot confirm');
select pg_temp.login(:thomas);
select is(public.confirm_death(:circle), 'reported', 'first confirmation (family)');
select is((select count(*)::int from public.sealed_messages where id = :death), 1 - 1, 'one confirmation is not enough');
select pg_temp.login(:doctor);
select is(public.confirm_death(:circle), 'confirmed', 'second confirmation (doctor): confirmed');
select pg_temp.login(:thomas);
select is((select count(*)::int from public.sealed_messages where id = :death), 1, 'after-death message opens for the family');
select pg_temp.as_admin();
select is((select applied_option from public.legacy_state where circle_id = :circle), 'twin', 'the will is applied');
select ok((select active from public.guardianship where circle_id = :circle), 'the guardian takes over');
select pg_temp.login(:julia);
select is(public.twin_access(:circle), 'legacy', 'Julia (allowed in the will) may talk to the twin');
select pg_temp.login(:thomas);
select is(public.twin_access(:circle), 'closed', 'others may not');

select * from finish();
rollback;
