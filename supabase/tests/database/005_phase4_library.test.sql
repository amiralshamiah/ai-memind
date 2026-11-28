-- Phase 4: self-messages and search visibility (§3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

\set peter  '''00000000-0000-4000-a000-000000000001'''
\set julia  '''00000000-0000-4000-a000-000000000002'''
\set doctor '''00000000-0000-4000-a000-000000000004'''
\set circle '''00000000-0000-4000-b000-000000000001'''

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

select pg_temp.login(:peter);
select is((select count(*)::int from public.self_messages), 1, 'subject reads own self-messages');
select lives_ok(format($$ insert into public.self_messages (circle_id, title) values (%L, 'Für Julia') $$, :circle), 'subject records a self-message');
select is((select hidden_from_family from public.self_messages where title = 'Für Julia'), true, 'self-messages are hidden from family by default');
select throws_ok(format($$ insert into public.self_messages (circle_id, title, audio_path) values (%L, 'X', 'other/self/x.webm') $$, :circle), '23514', null,
  'audio only under the circle''s self folder');
select ok((select count(*) from public.search_memories(:circle, 'Schulden')) = 1, 'subject finds hidden memories');

select pg_temp.login(:julia);
select is((select count(*)::int from public.self_messages), 0, 'family does not see hidden self-messages');
select throws_ok(format($$ insert into public.self_messages (circle_id, title) values (%L, 'X') $$, :circle), '42501', null, 'family cannot record self-messages');
select is((select count(*)::int from public.search_memories(:circle, 'Schulden')), 0, 'search never returns hidden memories to family');
select ok((select count(*) from public.search_memories(:circle, 'Hochzeit')) >= 1, 'family finds visible memories');
select pg_temp.login(:peter);
update public.self_messages set hidden_from_family = false where title = 'Für Julia';
select pg_temp.login(:julia);
select is((select count(*)::int from public.self_messages), 1, 'family sees a self-message once it is shared');

select pg_temp.login(:doctor);
select is((select count(*)::int from public.search_memories(:circle, 'Hochzeit')) + (select count(*)::int from public.self_messages), 0,
  'doctor finds nothing');

select * from finish();
rollback;
