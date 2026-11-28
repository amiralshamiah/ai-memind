-- Phase 6: family area (§5, §12): medications, appointments, daily summary, notification settings.
-- Days and times are Europe/Berlin. Reports describe use, never health (§10).

create table public.medications (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  circle_id  uuid not null references public.circles on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 120),
  dose       text check (dose is null or length(dose) <= 120),
  times      time[] not null default '{}' check (cardinality(times) <= 8),
  notes      text check (notes is null or length(notes) <= 500),
  active     bool not null default true
);
create index medications_circle_created_idx on public.medications (circle_id, created_at);

create table public.medication_events (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  circle_id     uuid not null references public.circles on delete cascade,
  medication_id uuid not null references public.medications on delete cascade,
  due_at        timestamptz not null,
  confirmed_at  timestamptz,
  confirmed_by  uuid references auth.users on delete set null,
  unique (medication_id, due_at)
);
create index medication_events_circle_due_idx on public.medication_events (circle_id, due_at);
create index medication_events_circle_created_idx on public.medication_events (circle_id, created_at);

create table public.appointments (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  circle_id  uuid not null references public.circles on delete cascade,
  title      text not null check (length(btrim(title)) between 1 and 200),
  kind       text not null check (kind in ('visit', 'doctor', 'other')),
  person_id  uuid references public.close_people on delete set null,
  starts_at  timestamptz not null,
  notes      text check (notes is null or length(notes) <= 500),
  created_by uuid references auth.users on delete set null default auth.uid()
);
create index appointments_circle_starts_idx on public.appointments (circle_id, starts_at);
create index appointments_circle_created_idx on public.appointments (circle_id, created_at);

create table public.daily_summaries (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  circle_id       uuid not null references public.circles on delete cascade,
  day             date not null,
  people_met      int not null default 0,
  hints_used      int not null default 0,
  mood            text check (mood is null or mood in ('gut', 'ruhig', 'unruhig', 'traurig', 'muede')),
  mood_entered_by uuid references auth.users on delete set null,  -- mood is only what a person entered (§10)
  text            text check (text is null or length(text) <= 2000),
  unique (circle_id, day)
);
create index daily_summaries_circle_created_idx on public.daily_summaries (circle_id, created_at);

-- In-app notices for now; sending email/push needs a provider (new processor, later).
create table public.notification_prefs (
  circle_id          uuid not null references public.circles on delete cascade,
  user_id            uuid not null references auth.users on delete cascade,
  created_at         timestamptz not null default now(),
  missed_medication  bool not null default true,
  daily_summary      bool not null default true,
  visit_reminder     bool not null default true,
  primary key (circle_id, user_id)
);

-- ---------------------------------------------------------------------------
-- RLS (§3): medications + appointments: subject/family RW, doctor R, patient mode R (subject account).
-- Daily summaries: subject, family R; mood written via set_mood(). Notification prefs: own row only.
-- ---------------------------------------------------------------------------
alter table public.medications        enable row level security;
alter table public.medication_events  enable row level security;
alter table public.appointments       enable row level security;
alter table public.daily_summaries    enable row level security;
alter table public.notification_prefs enable row level security;
revoke all on public.medications, public.medication_events, public.appointments, public.daily_summaries, public.notification_prefs from anon, authenticated;

create policy medications_select on public.medications for select to authenticated using (public.is_circle_member(circle_id));
create policy medications_insert on public.medications for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject', 'family']) and public.circle_unlocked(circle_id));
create policy medications_update on public.medications for update to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']) and public.circle_unlocked(circle_id))
  with check (public.is_circle_member(circle_id, array['subject', 'family']));
create policy medications_delete on public.medications for delete to authenticated using (public.is_circle_member(circle_id, array['subject', 'family']));
grant select, delete on public.medications to authenticated;
grant insert (circle_id, name, dose, times, notes, active) on public.medications to authenticated;
grant update (name, dose, times, notes, active) on public.medications to authenticated;

create policy medication_events_select on public.medication_events for select to authenticated using (public.is_circle_member(circle_id));
grant select on public.medication_events to authenticated;  -- created and confirmed through RPCs

create policy appointments_select on public.appointments for select to authenticated using (public.is_circle_member(circle_id));
create policy appointments_insert on public.appointments for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject', 'family']) and public.circle_unlocked(circle_id) and created_by = auth.uid()
              and (person_id is null or exists (select 1 from public.close_people p where p.id = person_id and p.circle_id = appointments.circle_id)));
create policy appointments_update on public.appointments for update to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']) and public.circle_unlocked(circle_id))
  with check (public.is_circle_member(circle_id, array['subject', 'family'])
              and (person_id is null or exists (select 1 from public.close_people p where p.id = person_id and p.circle_id = appointments.circle_id)));
create policy appointments_delete on public.appointments for delete to authenticated using (public.is_circle_member(circle_id, array['subject', 'family']));
grant select, delete on public.appointments to authenticated;
grant insert (circle_id, title, kind, person_id, starts_at, notes) on public.appointments to authenticated;
grant update (title, kind, person_id, starts_at, notes) on public.appointments to authenticated;

create policy daily_summaries_select on public.daily_summaries for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
grant select on public.daily_summaries to authenticated;

create policy notification_prefs_own on public.notification_prefs for all to authenticated
  using (user_id = auth.uid() and public.is_circle_member(circle_id, array['subject', 'family']))
  with check (user_id = auth.uid() and public.is_circle_member(circle_id, array['subject', 'family']));
grant select, insert, update, delete on public.notification_prefs to authenticated;

-- Audit (no medication names: only that something changed)
create or replace function public.audit_family_rows()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); details jsonb := '{}'::jsonb; verb text := lower(tg_op);
begin
  if tg_table_name = 'medication_events' then
    if tg_op <> 'UPDATE' or (r ->> 'confirmed_at') is null then return null; end if;
    verb := 'confirmed';
  elsif tg_table_name = 'appointments' then
    details := jsonb_build_object('kind', r -> 'kind');
  elsif tg_table_name = 'daily_summaries' then
    if tg_op = 'UPDATE' and (to_jsonb(old) ->> 'mood') is not distinct from (r ->> 'mood') then return null; end if;
    verb := 'mood_set';
  end if;
  perform public.write_audit((r ->> 'circle_id')::uuid, tg_table_name || '.' || verb, tg_table_name, (r ->> 'id')::uuid, details);
  return null;
end;
$$;
create trigger audit_medications after insert or update or delete on public.medications for each row execute function public.audit_family_rows();
create trigger audit_medication_events after update on public.medication_events for each row execute function public.audit_family_rows();
create trigger audit_appointments after insert or update or delete on public.appointments for each row execute function public.audit_family_rows();
create trigger audit_daily_summaries after insert or update on public.daily_summaries for each row execute function public.audit_family_rows();
revoke all on function public.audit_family_rows() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Medication day: create the day's doses (idempotent) and return them with their state.
-- A dose counts as missed 60 minutes after it was due without confirmation.
-- ---------------------------------------------------------------------------
create or replace function public.medication_day(p_circle_id uuid, p_day date default (now() at time zone 'Europe/Berlin')::date)
returns table (event_id uuid, medication_id uuid, name text, dose text, due_at timestamptz, confirmed_at timestamptz,
               confirmed_by uuid, state text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_circle_member(p_circle_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.medication_events (circle_id, medication_id, due_at)
  select m.circle_id, m.id, ((p_day + t) at time zone 'Europe/Berlin')
  from public.medications m, unnest(m.times) t
  where m.circle_id = p_circle_id and m.active
  on conflict on constraint medication_events_medication_id_due_at_key do nothing;
  return query
  select e.id, m.id, m.name, m.dose, e.due_at, e.confirmed_at, e.confirmed_by,
         case when e.confirmed_at is not null then 'confirmed'
              when e.due_at < now() - interval '60 minutes' then 'missed'
              when e.due_at <= now() + interval '60 minutes' then 'due'
              else 'later' end
  from public.medication_events e join public.medications m on m.id = e.medication_id
  where e.circle_id = p_circle_id
    and (e.due_at at time zone 'Europe/Berlin')::date = p_day
    and m.active
  order by e.due_at, m.name;
end;
$$;

create or replace function public.confirm_medication(p_event_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.medication_events;
begin
  select * into e from public.medication_events where id = p_event_id for update;
  if not found or not public.is_circle_member(e.circle_id, array['subject', 'family']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if e.confirmed_at is null then
    update public.medication_events set confirmed_at = now(), confirmed_by = auth.uid() where id = p_event_id;
  end if;
end;
$$;

-- Next visit for the patient home (§11): the person's photo only with consent; name and relation always.
create or replace function public.next_visit(p_circle_id uuid)
returns table (id uuid, title text, starts_at timestamptz, person_name text, person_relation text, photo_path text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.title, a.starts_at, p.name, p.relation,
         case when p.consent_status in ('granted', 'not_required') then p.photo_path end
  from public.appointments a
  left join public.close_people p on p.id = a.person_id
  where a.circle_id = p_circle_id and a.kind = 'visit'
    and a.starts_at >= now() - interval '2 hours'
    and public.is_circle_member(p_circle_id)
  order by a.starts_at limit 1
$$;

-- Daily summary (§12 phase 6): use, not health (§10). Stored, so the nightly job can keep history.
create or replace function public.daily_summary(p_circle_id uuid, p_day date default (now() at time zone 'Europe/Berlin')::date)
returns public.daily_summaries
language plpgsql security definer set search_path = '' as $$
declare
  hints int; remembered int; visits int; meds_total int; meds_confirmed int; meds_missed int;
  txt text; row public.daily_summaries;
begin
  if not public.is_circle_member(p_circle_id, array['subject', 'family']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform public.medication_day(p_circle_id, p_day);
  select count(*), count(*) filter (where remembered_at_level is not null) into hints, remembered
  from public.hint_requests where circle_id = p_circle_id and (created_at at time zone 'Europe/Berlin')::date = p_day;
  select count(*) into visits from public.appointments
  where circle_id = p_circle_id and kind = 'visit' and (starts_at at time zone 'Europe/Berlin')::date = p_day and starts_at <= now();
  select count(*), count(*) filter (where e.confirmed_at is not null),
         count(*) filter (where e.confirmed_at is null and e.due_at < now() - interval '60 minutes')
  into meds_total, meds_confirmed, meds_missed
  from public.medication_events e join public.medications m on m.id = e.medication_id
  where e.circle_id = p_circle_id and m.active and (e.due_at at time zone 'Europe/Berlin')::date = p_day;
  txt := format('%s Hinweise genutzt, davon %s selbst erinnert. %s Besuch(e). Medikamente: %s von %s bestätigt.',
                hints, remembered, visits, meds_confirmed, meds_total)
         || case when meds_missed > 0 then format(' %s nicht bestätigt.', meds_missed) else '' end;
  insert into public.daily_summaries (circle_id, day, people_met, hints_used, text)
  values (p_circle_id, p_day, visits, hints, txt)
  on conflict (circle_id, day) do update set people_met = excluded.people_met, hints_used = excluded.hints_used, text = excluded.text
  returning * into row;
  return row;
end;
$$;

create or replace function public.set_mood(p_circle_id uuid, p_mood text, p_day date default (now() at time zone 'Europe/Berlin')::date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_circle_member(p_circle_id, array['subject', 'family']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.daily_summaries (circle_id, day, mood, mood_entered_by) values (p_circle_id, p_day, p_mood, auth.uid())
  on conflict (circle_id, day) do update set mood = excluded.mood, mood_entered_by = excluded.mood_entered_by;
end;
$$;

-- "What's missing" (§12 phase 6): gentle suggestions that make Memind more useful.
create or replace function public.missing_suggestions(p_circle_id uuid)
returns table (kind text, ref_id uuid, label text)
language sql stable security definer set search_path = '' as $$
  select * from (
    select 'person_photo'::text, p.id, p.name from public.close_people p
    where p.circle_id = p_circle_id and p.photo_path is null and p.consent_status in ('granted', 'not_required')
    union all
    select 'person_consent', p.id, p.name from public.close_people p
    where p.circle_id = p_circle_id and p.consent_status = 'pending' and p.life_status = 'living'
      and p.created_at < now() - interval '7 days' and (p.consent_token_expires_at is null or p.consent_token_expires_at < now())
    union all
    select 'life_area', null, a.life_area from public.life_area_coverage(p_circle_id) a where a.memories = 0
    union all
    select 'no_pin', null, null from public.circles c where c.id = p_circle_id and c.patient_pin_hash is null
    union all
    select 'no_guardian', null, null where not exists (select 1 from public.guardianship g where g.circle_id = p_circle_id)
    union all
    select 'no_visit', null, null where not exists (
      select 1 from public.appointments a where a.circle_id = p_circle_id and a.kind = 'visit' and a.starts_at > now())
  ) s
  where public.is_circle_member(p_circle_id, array['subject', 'family'])
$$;

do $$
declare f text;
begin
  foreach f in array array['public.medication_day(uuid, date)', 'public.confirm_medication(uuid)', 'public.next_visit(uuid)',
    'public.daily_summary(uuid, date)', 'public.set_mood(uuid, text, date)', 'public.missing_suggestions(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
