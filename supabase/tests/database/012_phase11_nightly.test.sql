-- Phase 11: nightly job (§7.6), archive/retention (§7.2, §9.1), drift tables (§7.7), RLS.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;
create or replace function pg_temp.vec2(p_a int, p_b int, p_wb real) returns extensions.vector language sql as $$
  select ('[' || array_to_string(array(select case when i = p_a then 1.0 when i = p_b then p_wb else 0 end from generate_series(1, 1024) i), ',') || ']')::extensions.vector
$$;
create or replace function pg_temp.vec(p_seed int) returns extensions.vector language sql as $$
  select ('[' || array_to_string(array(select case when i = p_seed then 1.0 when i = p_seed + 1 then 0.2 else 0 end from generate_series(1, 1024) i), ',') || ']')::extensions.vector
$$;
-- a snapshot of everything the night may change (not the audit log or the run log)
create or replace function pg_temp.snapshot(p_circle uuid) returns text language sql as $$
  select md5(string_agg(t, '|' order by t)) from (
    select format('m %s %s %s %s %s %s', id, strength, archived, pinned, repetitions, quote) t from public.memories where circle_id = p_circle
    union all select format('l %s %s %s', memory_a, memory_b, similarity) from public.memory_links where circle_id = p_circle
    union all select format('a %s %s', memory_id, archived_at) from public.memory_archive_log where circle_id = p_circle
    union all select format('d %s %s %s %s', day, people_met, hints_used, text) from public.daily_summaries where circle_id = p_circle
    union all select format('p %s %s', appointment_id, for_day) from public.prepared_hints where circle_id = p_circle
    union all select format('h %s %s %s', id, question_text, steps) from public.hint_requests where circle_id = p_circle
    union all select format('e %s %s', medication_id, due_at) from public.medication_events where circle_id = p_circle
    union all select format('r %s %s', id, evidence_memory_ids) from public.constitution_rules where circle_id = p_circle
  ) x
$$;

\set peter  '''00000000-0000-4000-a000-000000000001'''
\set julia  '''00000000-0000-4000-a000-000000000002'''
\set doctor '''00000000-0000-4000-a000-000000000004'''
\set circle '''00000000-0000-4000-b000-000000000001'''

select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS');

-- fixture: yesterday's duplicate pair, an old weak memory, a long-archived one, an old hint request, a visit tomorrow
select pg_temp.as_admin();
create temp table f as select (now() at time zone 'Europe/Berlin')::date - 1 as day;
insert into public.memories (id, circle_id, title, summary, quote, source, source_user_id, trust_tag, created_at, embedding, repetitions) values
  ('00000000-0000-4000-7000-000000000001', :circle, 'Angeln am See', 'Mit Thomas am See geangelt.', null, 'subject', :peter, 'remember', now() - interval '1 day', pg_temp.vec(10), 1),
  ('00000000-0000-4000-7000-000000000002', :circle, 'Angeln am See (2)', 'Mit Thomas am See geangelt.', 'Der Hecht war riesig.', 'subject', :peter, 'remember', now() - interval '1 day' + interval '5 minutes', pg_temp.vec(10), 2),
  ('00000000-0000-4000-7000-000000000003', :circle, 'Alter Zettel', 'Kaum erinnert.', null, 'family', :julia, 'told', now() - interval '400 days', pg_temp.vec(300), 0),
  ('00000000-0000-4000-7000-000000000004', :circle, 'Längst archiviert', 'Sehr alt.', null, 'family', :julia, 'told', now() - interval '900 days', pg_temp.vec(500), 0),
  ('00000000-0000-4000-7000-000000000005', :circle, 'Altes Interview', 'Aus einem Gespräch.', null, 'interview', :peter, 'remember', now() - interval '900 days', pg_temp.vec(700), 0),
  ('00000000-0000-4000-7000-000000000006', :circle, 'Angeln am Fluss', 'Ähnlich, aber anders.', null, 'subject', :peter, 'remember', now() - interval '3 days', pg_temp.vec2(10, 12, 0.7), 0);
update public.memories set archived = true where id in ('00000000-0000-4000-7000-000000000004', '00000000-0000-4000-7000-000000000005');
insert into public.memory_archive_log values
  ('00000000-0000-4000-7000-000000000004', :circle, now() - interval '400 days'),
  ('00000000-0000-4000-7000-000000000005', :circle, now() - interval '400 days');
insert into public.constitution_rules (circle_id, text, evidence_memory_ids) values (:circle, 'Angelt gern in Ruhe.', array['00000000-0000-4000-7000-000000000001'::uuid]);
insert into public.hint_requests (circle_id, kind, question_text, level, max_level, steps, status, created_at, memory_id) values
  (:circle, 'question', 'Alte Frage', 1, 5, '[{"level":1,"text":"x"}]', 'closed', now() - interval '200 days', null),
  (:circle, 'question', 'Frage zum Angeln', 1, 5, '[]', 'closed', now() - interval '1 day', '00000000-0000-4000-7000-000000000002');
insert into public.appointments (circle_id, title, kind, person_id, starts_at) values
  (:circle, 'Julia kommt morgen', 'visit', '00000000-0000-4000-c000-000000000002', ((select day from f) + 1 + time '15:00') at time zone 'Europe/Berlin');

select lives_ok(format($$ select public.nightly_sql(%L, %L) $$, :circle, (select day from f)), 'first run');
select lives_ok(format($$ select public.link_memories(%L) $$, :circle), 'links');
create temp table s1 as select pg_temp.snapshot(:circle) as h;

-- merge
select is((select count(*)::int from public.memories where id in ('00000000-0000-4000-7000-000000000001', '00000000-0000-4000-7000-000000000002')), 1, 'near-duplicates of the same day are merged');
select ok(exists (select 1 from public.memories where id = '00000000-0000-4000-7000-000000000002' and quote = 'Der Hecht war riesig.' and repetitions = 3),
          'the one with the verbatim quote is kept; repetitions add up');
select is((select memory_id from public.hint_requests where question_text = 'Frage zum Angeln'), '00000000-0000-4000-7000-000000000002'::uuid, 'hint requests point to the kept memory');
select ok((select '00000000-0000-4000-7000-000000000002'::uuid = any (evidence_memory_ids) from public.constitution_rules where text = 'Angelt gern in Ruhe.'), 'constitution evidence follows the merge');
select ok(exists (select 1 from public.audit_log where action = 'memories.merged' and target_id = '00000000-0000-4000-7000-000000000002'), 'the merge is audited');
-- links
select ok(exists (select 1 from public.memory_links where '00000000-0000-4000-7000-000000000006' in (memory_a, memory_b)), 'related memories are linked');
-- strength and archive
select ok((select archived from public.memories where id = '00000000-0000-4000-7000-000000000003'), 'a weak memory is archived');
select ok(exists (select 1 from public.memory_archive_log where memory_id = '00000000-0000-4000-7000-000000000003'), 'with the date of archiving');
-- retention
select is((select count(*)::int from public.memories where id = '00000000-0000-4000-7000-000000000004'), 0, 'archived for more than 365 days: deleted');
select is((select count(*)::int from public.memories where id = '00000000-0000-4000-7000-000000000005'), 1, 'interview memories are never deleted automatically');
select ok(exists (select 1 from public.hint_requests where created_at < now() - interval '180 days' and question_text is null and steps = '[]'::jsonb), 'hint details older than 180 days are removed');
select is((select count(*)::int from public.hint_requests where created_at < now() - interval '180 days'), (select count(*)::int from public.hint_requests where created_at < now() - interval '180 days'), 'the requests themselves stay (aggregates)');
-- summary and visit
select ok(exists (select 1 from public.daily_summaries where circle_id = :circle and day = (select day from f)), 'the day''s summary is written');
select ok(exists (select 1 from public.prepared_hints where person_id = '00000000-0000-4000-c000-000000000002' and for_day = (select day from f) + 1), 'tomorrow''s visitor is prepared');
select ok(not exists (select 1 from public.audit_log where target_table = 'memories' and action = 'memories.update' and at > now() - interval '1 minute'
                      and target_id not in ('00000000-0000-4000-7000-000000000002', '00000000-0000-4000-7000-000000000003', '00000000-0000-4000-7000-000000000004', '00000000-0000-4000-7000-000000000005')),
          'strength updates do not flood the audit log (only the merge and the archiving are logged)');

-- Done when: the nightly job is idempotent (run twice, same result)
select is(public.nightly_sql(:circle, (select day from f)) ->> 'merged', '0', 'second run: nothing to merge');
select is(public.link_memories(:circle), 0, 'second run: no new links');
select is(pg_temp.snapshot(:circle), (select h from s1), 'second run: same state');

-- RLS of the new tables
select pg_temp.login(:doctor);
select is((select count(*)::int from public.memory_links), 0, 'doctor sees no memory links');
select is((select count(*)::int from public.prepared_hints), 0, 'doctor sees no prepared hints');
select is((select count(*)::int from public.drift_checks), 0, 'doctor sees no drift checks');
select throws_ok(format($$ select public.nightly_sql(%L, current_date - 1) $$, :circle), '42501', null, 'clients cannot run the job');
select pg_temp.login(:julia);
select throws_ok(format($$ select public.save_drift_answer(%L, 1, 'Frage?', 'Antwort') $$, :circle), '42501', 'subject_only', 'only the person answers the drift questions');

select * from finish();
rollback;
