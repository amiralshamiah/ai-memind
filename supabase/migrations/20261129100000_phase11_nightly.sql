-- Phase 11: nightly job ("digitales Schlafen", §7.6), archive and retention (§7.2, §9.1), drift check (§7.7).
-- Everything here is idempotent for a given day: the reference time is the end of that day (Europe/Berlin),
-- not now(), so a second run finds nothing left to do and computes the same values.

-- ---------------------------------------------------------------------------
create table public.memory_links (
  circle_id  uuid not null references public.circles on delete cascade,
  memory_a   uuid not null references public.memories on delete cascade,
  memory_b   uuid not null references public.memories on delete cascade,
  similarity real not null,
  created_at timestamptz not null default now(),
  primary key (memory_a, memory_b),
  check (memory_a < memory_b)
);
create index memory_links_b_idx on public.memory_links (memory_b);

-- When a memory was archived (§7.2: deleted after 365 days archived). A separate table, so the
-- memories table of phase 3 stays as it is.
create table public.memory_archive_log (
  memory_id   uuid primary key references public.memories on delete cascade,
  circle_id   uuid not null references public.circles on delete cascade,
  archived_at timestamptz not null
);

-- Tomorrow's visitors, prepared at night: the patient home offers their person card (§7.6).
create table public.prepared_hints (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  circle_id      uuid not null references public.circles on delete cascade,
  for_day        date not null,
  appointment_id uuid not null references public.appointments on delete cascade,
  person_id      uuid not null references public.close_people on delete cascade,
  unique (appointment_id)
);

-- Drift check (§7.7): 20 fixed questions, the subject's own answers; monthly comparison with the twin.
create table public.drift_questions (
  circle_id      uuid not null references public.circles on delete cascade,
  idx            int not null check (idx between 1 and 20),
  question       text not null check (length(question) <= 300),
  subject_answer text not null check (length(btrim(subject_answer)) between 1 and 2000),
  answered_at    timestamptz not null default now(),
  primary key (circle_id, idx)
);
create table public.drift_checks (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  circle_id  uuid not null references public.circles on delete cascade,
  month      date not null check (extract(day from month) = 1),
  score      real not null check (score between 0 and 1),
  alert      bool not null,
  details    jsonb not null, -- [{idx, question, subject_answer, twin_answer, trust, similarity}]
  provider   text not null,
  unique (circle_id, month)
);

-- One row per circle and day the job ran (first result kept; reruns only count).
create table public.nightly_runs (
  circle_id   uuid not null references public.circles on delete cascade,
  day         date not null,
  first_run   timestamptz not null default now(),
  last_run    timestamptz not null default now(),
  runs        int not null default 1,
  result      jsonb not null,
  primary key (circle_id, day)
);

alter table public.memory_links       enable row level security;
alter table public.memory_archive_log enable row level security;
alter table public.prepared_hints     enable row level security;
alter table public.drift_questions    enable row level security;
alter table public.drift_checks       enable row level security;
alter table public.nightly_runs       enable row level security;
revoke all on public.memory_links, public.memory_archive_log, public.prepared_hints, public.drift_questions, public.drift_checks, public.nightly_runs from anon, authenticated;
grant all on public.memory_links, public.memory_archive_log, public.prepared_hints, public.drift_questions, public.drift_checks, public.nightly_runs to service_role;

-- links: visible when both memories are
create policy memory_links_select on public.memory_links for select to authenticated using (
  exists (select 1 from public.memories m where m.id = memory_a and public.can_read_memory(m.circle_id, m.hidden_from_family, m.source_user_id))
  and exists (select 1 from public.memories m where m.id = memory_b and public.can_read_memory(m.circle_id, m.hidden_from_family, m.source_user_id)));
grant select on public.memory_links to authenticated;
create policy memory_archive_log_select on public.memory_archive_log for select to authenticated using (public.can_manage_circle(circle_id));
grant select on public.memory_archive_log to authenticated;
create policy prepared_hints_select on public.prepared_hints for select to authenticated using (public.is_circle_member(circle_id, array['subject', 'family']));
grant select on public.prepared_hints to authenticated;
-- drift questions: the subject writes (own answers); the active guardian reads
create policy drift_questions_select on public.drift_questions for select to authenticated using (public.can_manage_circle(circle_id));
grant select on public.drift_questions to authenticated;
-- drift checks: the family is alerted and sees the difference (§7.7)
create policy drift_checks_select on public.drift_checks for select to authenticated
  using (public.is_circle_member(circle_id, array['subject'])
         or (public.is_circle_member(circle_id, array['family']) and public.has_consent(circle_id, 'family_access')));
grant select on public.drift_checks to authenticated;
create policy nightly_runs_select on public.nightly_runs for select to authenticated using (public.can_manage_circle(circle_id));
grant select on public.nightly_runs to authenticated;

create or replace function public.save_drift_answer(p_circle_id uuid, p_idx int, p_question text, p_answer text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_circle_member(p_circle_id, array['subject']) then raise exception 'subject_only' using errcode = '42501'; end if;
  if not public.circle_unlocked(p_circle_id) then raise exception 'circle_locked' using errcode = 'P0001'; end if;
  insert into public.drift_questions (circle_id, idx, question, subject_answer) values (p_circle_id, p_idx, p_question, btrim(p_answer))
  on conflict (circle_id, idx) do update set question = excluded.question, subject_answer = excluded.subject_answer, answered_at = now();
end;
$$;
revoke all on function public.save_drift_answer(uuid, int, text, text) from public, anon;
grant execute on function public.save_drift_answer(uuid, int, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Memory strength at a fixed point in time (§7.2), so a rerun computes the same value.
create or replace function public.memory_strength_at(p_repetitions int, p_intensity real, p_last timestamptz, p_created timestamptz, p_at timestamptz)
returns real language sql immutable as $$
  select ((1 + coalesce(p_repetitions, 0)) * (1 + coalesce(p_intensity, 0.5))
          * exp(-greatest(0, extract(epoch from (p_at - coalesce(p_last, p_created))) / 86400.0) / 30.0))::real
$$;

-- The nightly strength update is summarised in one audit row ("nightly.run"), not one row per memory.
create or replace function public.audit_memories()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.memories := coalesce(new, old);
begin
  if tg_op = 'UPDATE' and (to_jsonb(old) - 'strength' - 'embedding') = (to_jsonb(new) - 'strength' - 'embedding') then
    return null; -- only strength or the embedding changed: computed values, not a change by a person
  end if;
  perform public.write_audit(r.circle_id, 'memories.' || lower(tg_op), 'memories', r.id,
    jsonb_build_object('source', r.source, 'trust_tag', r.trust_tag, 'life_area', r.life_area, 'hidden_from_family', r.hidden_from_family,
                       'archived', r.archived));
  return null;
end;
$$;

-- Doses of a day, without a signed-in member (for the job). medication_day keeps its check for clients.
create or replace function public.ensure_medication_events(p_circle_id uuid, p_day date)
returns void language sql security definer set search_path = '' as $$
  insert into public.medication_events (circle_id, medication_id, due_at)
  select m.circle_id, m.id, ((p_day + t) at time zone 'Europe/Berlin')
  from public.medications m, unnest(m.times) t
  where m.circle_id = p_circle_id and m.active
  on conflict on constraint medication_events_medication_id_due_at_key do nothing
$$;

-- The daily summary, computed without a signed-in member (the job); daily_summary checks the caller.
create or replace function public.daily_summary_compute(p_circle_id uuid, p_day date)
returns public.daily_summaries
language plpgsql security definer set search_path = '' as $$
declare
  hints int; remembered int; visits int; meds_total int; meds_confirmed int; meds_missed int;
  txt text; row public.daily_summaries;
begin
  select count(*), count(*) filter (where remembered_at_level is not null) into hints, remembered
  from public.hint_requests where circle_id = p_circle_id and (created_at at time zone 'Europe/Berlin')::date = p_day;
  select count(*) into visits from public.appointments
  where circle_id = p_circle_id and kind = 'visit' and (starts_at at time zone 'Europe/Berlin')::date = p_day and starts_at <= now();
  select count(*), count(*) filter (where e.confirmed_at is not null),
         count(*) filter (where e.confirmed_at is null and e.due_at < now() - interval '60 minutes')
  into meds_total, meds_confirmed, meds_missed
  from public.medication_events e join public.medications m on m.id = e.medication_id
  where e.circle_id = p_circle_id and m.active and (e.due_at at time zone 'Europe/Berlin')::date = p_day;
  txt := case when hints = 0 then 'Keine Hinweise genutzt.'
              when hints = 1 then format('1 Hinweis genutzt%s.', case when remembered = 1 then ', selbst erinnert' else '' end)
              else format('%s Hinweise genutzt, %s davon selbst erinnert.', hints, remembered) end
         || ' ' || case when visits = 0 then 'Kein Besuch.' when visits = 1 then '1 Besuch.' else format('%s Besuche.', visits) end
         || case when meds_total = 0 then ''
                 else format(' Medikamente: %s von %s bestätigt', meds_confirmed, meds_total)
                      || case when meds_missed > 0 then format(', %s nicht bestätigt.', meds_missed) else '.' end end;
  insert into public.daily_summaries (circle_id, day, people_met, hints_used, text)
  values (p_circle_id, p_day, visits, hints, txt)
  on conflict (circle_id, day) do update set people_met = excluded.people_met, hints_used = excluded.hints_used, text = excluded.text
    where (public.daily_summaries.people_met, public.daily_summaries.hints_used, public.daily_summaries.text)
          is distinct from (excluded.people_met, excluded.hints_used, excluded.text)
  returning * into row;
  if row.id is null then select * into row from public.daily_summaries where circle_id = p_circle_id and day = p_day; end if;
  return row;
end;
$$;
revoke all on function public.daily_summary_compute(uuid, date), public.ensure_medication_events(uuid, date) from public, anon, authenticated;

create or replace function public.daily_summary(p_circle_id uuid, p_day date default (now() at time zone 'Europe/Berlin')::date)
returns public.daily_summaries
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_circle_member(p_circle_id, array['subject', 'family']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform public.medication_day(p_circle_id, p_day);
  return public.daily_summary_compute(p_circle_id, p_day);
end;
$$;

-- ---------------------------------------------------------------------------
-- The database part of the night for one circle and one (finished) day. Service role only.
create or replace function public.nightly_sql(p_circle_id uuid, p_day date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ref timestamptz := ((p_day + 1)::timestamp at time zone 'Europe/Berlin');  -- end of the day
  merged int := 0; strengthened int; archived int; deleted int; trimmed int; prepared int;
  d record;
begin
  -- 1. near-duplicates of the same day (§7.6): similarity >= 0.92, same people, same author, trust and visibility.
  --    The keeper is pinned first, then the one with a verbatim quote, then the older one; its text never changes.
  for d in
    with day_mem as (
      select m.*, coalesce((select array_agg(mp.person_id order by mp.person_id) from public.memory_people mp where mp.memory_id = m.id), '{}') as people
      from public.memories m
      where m.circle_id = p_circle_id and m.embedding is not null and (m.created_at at time zone 'Europe/Berlin')::date = p_day
    )
    select k.id as keep_id, x.id as drop_id
    from day_mem k join day_mem x
      on k.id <> x.id and k.trust_tag = x.trust_tag and k.hidden_from_family = x.hidden_from_family
     and k.source_user_id is not distinct from x.source_user_id and k.people = x.people
     and 1 - (k.embedding operator(extensions.<=>) x.embedding) >= 0.92
     and (k.pinned, k.quote is not null, -extract(epoch from k.created_at), k.id::text) > (x.pinned, x.quote is not null, -extract(epoch from x.created_at), x.id::text)
    order by k.created_at, k.id
  loop
    continue when not exists (select 1 from public.memories where id = d.keep_id) or not exists (select 1 from public.memories where id = d.drop_id);
    update public.memories k set
      repetitions = k.repetitions + x.repetitions,
      intensity = greatest(k.intensity, x.intensity),
      pinned = k.pinned or x.pinned,
      last_recalled_at = greatest(k.last_recalled_at, x.last_recalled_at)
    from public.memories x where k.id = d.keep_id and x.id = d.drop_id;
    update public.hint_requests set memory_id = d.keep_id where memory_id = d.drop_id;
    delete from public.review_queue r where r.memory_id = d.drop_id
      and exists (select 1 from public.review_queue q where q.memory_id = d.keep_id);
    update public.review_queue set memory_id = d.keep_id where memory_id = d.drop_id;
    update public.constitution_rules set evidence_memory_ids = array_replace(evidence_memory_ids, d.drop_id, d.keep_id)
    where circle_id = p_circle_id and d.drop_id = any (evidence_memory_ids);
    perform public.write_audit(p_circle_id, 'memories.merged', 'memories', d.keep_id, jsonb_build_object('merged_id', d.drop_id));
    delete from public.memories where id = d.drop_id;
    merged := merged + 1;
  end loop;

  -- 2. strength at the end of the day, then archive weak ones (§7.2); pinned memories are never archived
  with s as (
    select m.id, round(public.memory_strength_at(m.repetitions, m.intensity, m.last_recalled_at, m.created_at, ref)::numeric, 4)::real as v
    from public.memories m where m.circle_id = p_circle_id and not m.archived
  )
  update public.memories m set strength = s.v from s where m.id = s.id and m.strength is distinct from s.v;
  get diagnostics strengthened = row_count;

  with a as (
    update public.memories m set archived = true
    where m.circle_id = p_circle_id and not m.archived and not m.pinned and m.strength < 0.2
    returning m.id
  )
  insert into public.memory_archive_log (memory_id, circle_id, archived_at) select a.id, p_circle_id, ref from a
  on conflict (memory_id) do nothing;
  get diagnostics archived = row_count;

  -- 3. retention (§7.2, §9.1)
  with del as (
    delete from public.memories m using public.memory_archive_log l
    where l.memory_id = m.id and m.circle_id = p_circle_id and m.archived and not m.pinned
      and m.source not in ('interview', 'self_message') and l.archived_at <= ref - interval '365 days'
    returning m.id
  ) select count(*) into deleted from del;

  update public.hint_requests set question_text = null, steps = '[]'::jsonb
  where circle_id = p_circle_id and created_at < ref - interval '180 days' and (question_text is not null or steps <> '[]'::jsonb);
  get diagnostics trimmed = row_count;
  delete from public.twin_usage where circle_id = p_circle_id and day < p_day - 30;

  -- 4. the day's summary for the family (§12 phase 6), with the day's doses recorded
  perform public.ensure_medication_events(p_circle_id, p_day);
  perform public.daily_summary_compute(p_circle_id, p_day);

  -- 5. tomorrow's visitors: their person card is prepared for the patient home
  insert into public.prepared_hints (circle_id, for_day, appointment_id, person_id)
  select a.circle_id, (a.starts_at at time zone 'Europe/Berlin')::date, a.id, a.person_id
  from public.appointments a join public.close_people p on p.id = a.person_id
  where a.circle_id = p_circle_id and a.kind = 'visit'
    and (a.starts_at at time zone 'Europe/Berlin')::date = p_day + 1
    and p.consent_status in ('granted', 'not_required') and p.life_status = 'living'
  on conflict (appointment_id) do nothing;
  get diagnostics prepared = row_count;

  return jsonb_build_object('merged', merged, 'strength_updated', strengthened, 'archived', archived, 'deleted', deleted,
                            'hint_details_removed', trimmed, 'prepared_visits', prepared);
end;
$$;

-- Related memories (§7.6): the 5 nearest of each memory with similarity >= 0.75 (below the merge threshold).
create or replace function public.link_memories(p_circle_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with m as (select id, embedding from public.memories where circle_id = p_circle_id and not archived and embedding is not null),
  pairs as (
    select a.id as a, b.id as b, (1 - (a.embedding operator(extensions.<=>) b.embedding))::real as sim,
           row_number() over (partition by a.id order by a.embedding operator(extensions.<=>) b.embedding, b.id) as rn
    from m a join m b on a.id <> b.id
  )
  insert into public.memory_links (circle_id, memory_a, memory_b, similarity)
  select distinct p_circle_id, least(a, b), greatest(a, b), round(sim::numeric, 4)::real
  from pairs where rn <= 5 and sim >= 0.75 and sim < 0.92
  on conflict (memory_a, memory_b) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Records the run (first result kept; reruns only counted).
create or replace function public.record_nightly_run(p_circle_id uuid, p_day date, p_result jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.nightly_runs (circle_id, day, result) values (p_circle_id, p_day, p_result)
  on conflict (circle_id, day) do update set runs = public.nightly_runs.runs + 1, last_run = now()
$$;
revoke all on function public.nightly_sql(uuid, date), public.link_memories(uuid), public.record_nightly_run(uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.nightly_sql(uuid, date), public.link_memories(uuid), public.record_nightly_run(uuid, date, jsonb) to service_role;

-- What the patient home offers today: prepared visitor cards (with consent).
create or replace function public.prepared_today(p_circle_id uuid)
returns table (person_id uuid, appointment_id uuid)
language sql stable security definer set search_path = '' as $$
  select h.person_id, h.appointment_id from public.prepared_hints h
  join public.close_people p on p.id = h.person_id and p.consent_status in ('granted', 'not_required')
  where h.circle_id = p_circle_id and h.for_day = (now() at time zone 'Europe/Berlin')::date
    and public.is_circle_member(p_circle_id, array['subject'])
$$;
revoke all on function public.prepared_today(uuid) from public, anon;
grant execute on function public.prepared_today(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Schedule (§7.6, 02:00 Europe/Berlin): an hourly tick that calls the Edge Function "nightly" at 2 a.m. Berlin.
-- URL and key come from Supabase Vault (secrets "memind_functions_url", "memind_service_role_key");
-- without them (local development) the tick does nothing.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.nightly_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare url text; key text;
begin
  if extract(hour from now() at time zone 'Europe/Berlin') <> 2 then return; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'memind_functions_url';
  select decrypted_secret into key from vault.decrypted_secrets where name = 'memind_service_role_key';
  if url is null or key is null then raise notice 'nightly: vault secrets missing, skipped'; return; end if;
  perform net.http_post(url := url || '/nightly', body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'), timeout_milliseconds := 300000);
end;
$$;
revoke all on function public.nightly_tick() from public, anon, authenticated;

select cron.schedule('memind-nightly', '7 * * * *', $$select public.nightly_tick()$$);
