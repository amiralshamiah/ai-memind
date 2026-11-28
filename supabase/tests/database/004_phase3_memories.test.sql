-- Phase 3: interviews, transcripts, memories — RLS per role (§3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

\set peter    '''00000000-0000-4000-a000-000000000001'''
\set julia    '''00000000-0000-4000-a000-000000000002'''
\set thomas   '''00000000-0000-4000-a000-000000000003'''
\set doctor   '''00000000-0000-4000-a000-000000000004'''
\set circle   '''00000000-0000-4000-b000-000000000001'''

-- a hidden memory by Peter and one by Thomas
select pg_temp.as_admin();
insert into public.memories (id, circle_id, title, quote, life_area, source, source_user_id, trust_tag, hidden_from_family) values
  ('00000000-0000-4000-e000-0000000000a1', :circle, 'Geheimnis', 'Nur für mich.', 'values', 'subject', :peter, 'remember', true),
  ('00000000-0000-4000-e000-0000000000a2', :circle, 'Von Thomas', 'Papa hat erzählt.', 'family', 'family', :thomas, 'told', false);

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- subject
select pg_temp.login(:peter);
select ok((select count(*) from public.memories) >= 7, 'subject reads all memories of the circle');
select ok((select count(*) from public.memories where hidden_from_family) >= 2, 'including the hidden ones');
select is((select count(*)::int from public.interviews), 1, 'subject reads interviews');
select is((select count(*)::int from public.interview_turns), 2, 'subject reads transcripts');
select lives_ok(format($$ insert into public.memories (circle_id, title, source, source_user_id, trust_tag) values (%L, 'Selbst geschrieben', 'subject', %L, 'remember') $$, :circle, :peter),
  'subject writes own memories');
select throws_ok(format($$ insert into public.memories (circle_id, title, source, source_user_id, trust_tag) values (%L, 'X', 'interview', %L, 'remember') $$, :circle, :peter),
  '42501', null, 'interview memories come only from the interview function');
select throws_ok($$ select embedding from public.memories $$, '42501', null, 'embeddings are not readable by clients');
select throws_ok(format($$ insert into public.interviews (circle_id, life_area) values (%L, 'work') $$, :circle), '42501', null, 'interviews are written only by the function');

-- family with family_access (seed: granted)
select pg_temp.login(:julia);
select ok((select count(*) from public.memories) >= 3, 'family reads the memories that are not hidden');
select is((select count(*)::int from public.memories where hidden_from_family), 0, 'family never sees hidden memories');
select is((select count(*)::int from public.interviews), 0, 'family cannot read interviews');
select is((select count(*)::int from public.interview_turns), 0, 'family cannot read transcripts');
select lives_ok(format($$ insert into public.memories (circle_id, title, source, source_user_id, trust_tag) values (%L, 'Julias Erinnerung', 'family', %L, 'told') $$, :circle, :julia),
  'family adds a told memory');
select throws_ok(format($$ insert into public.memories (circle_id, title, source, source_user_id, trust_tag) values (%L, 'Erfunden', 'family', %L, 'remember') $$, :circle, :julia),
  '42501', null, 'family entries are always "told"');
select is_empty($$ update public.memories set title = 'X' where source_user_id = '00000000-0000-4000-a000-000000000003' returning id $$,
  'family cannot edit someone else''s memory');
select is_empty($$ update public.memories set title = 'X' where source = 'interview' returning id $$, 'family cannot edit the person''s memories');
select is((select count(*)::int from public.memory_people), 1, 'family reads links of visible memories');

-- without family_access, family sees only their own entries
select pg_temp.login(:peter);
select public.set_consent(:circle, 'family_access', false);
select pg_temp.login(:julia);
select is((select array_agg(title order by title) from public.memories), array['Julias Erinnerung', 'Sonntagsbraten bei Oma'], 'without family_access family sees only their own entries');
select is((select count(*)::int from public.memory_people), 0, 'and no links of other memories');

-- doctor
select pg_temp.login(:doctor);
select is((select count(*)::int from public.memories), 0, 'doctor reads no memories');
select is((select count(*)::int from public.interviews), 0, 'doctor reads no interviews');
select is((select count(*)::int from public.life_area_coverage(:circle)), 0, 'doctor gets no coverage');

-- coverage
select pg_temp.login(:peter);
select is((select memories from public.life_area_coverage(:circle) where life_area = 'school'), 1, 'coverage counts memories per area');
select is((select count(*)::int from public.life_area_coverage(:circle)), 10, 'coverage lists all ten life areas');

select * from finish();
rollback;
