-- Phase 9: usage reports and doctor notes (§3, §5, §10).
-- Reports count use of Memind only: no memory content, no question texts, no names, no rates or trends,
-- no recall outcomes, no mood (§10: "Reports describe use, not health status").

create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  circle_id    uuid not null references public.circles on delete cascade,
  period       text not null check (period in ('week', 'month')),
  period_start date not null,
  period_end   date not null,
  data         jsonb not null,
  pdf_path     text, -- PDFs are generated on request and not stored (data minimisation)
  unique (circle_id, period, period_start),
  check (period_end > period_start)
);

create table public.doctor_notes (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  circle_id      uuid not null references public.circles on delete cascade,
  report_id      uuid not null references public.reports on delete cascade,
  author_user_id uuid not null references auth.users on delete cascade default auth.uid(),
  text           text not null check (length(btrim(text)) between 1 and 2000)
);
create index doctor_notes_report_idx on public.doctor_notes (report_id, created_at);

-- Who may read reports (§3): subject, family, doctor (only with doctor_reports).
create or replace function public.can_read_reports(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select public.is_circle_member(p_circle_id, array['subject', 'family'])
      or (public.is_circle_member(p_circle_id, array['doctor']) and public.has_consent(p_circle_id, 'doctor_reports'))
$$;
revoke all on function public.can_read_reports(uuid) from public, anon;
grant execute on function public.can_read_reports(uuid) to authenticated;

alter table public.reports      enable row level security;
alter table public.doctor_notes enable row level security;
revoke all on public.reports, public.doctor_notes from anon, authenticated;

create policy reports_select on public.reports for select to authenticated using (public.can_read_reports(circle_id));
grant select (id, created_at, updated_at, circle_id, period, period_start, period_end, data) on public.reports to authenticated;
grant all on public.reports, public.doctor_notes to service_role;

-- Notes: written by doctors (own notes only); read by the doctors of the circle, the subject and the active guardian.
create policy doctor_notes_select on public.doctor_notes for select to authenticated
  using ((public.is_circle_member(circle_id, array['doctor']) and public.has_consent(circle_id, 'doctor_reports'))
         or public.can_manage_circle(circle_id));
create policy doctor_notes_insert on public.doctor_notes for insert to authenticated
  with check (author_user_id = auth.uid() and public.is_circle_member(circle_id, array['doctor'])
              and public.has_consent(circle_id, 'doctor_reports')
              and exists (select 1 from public.reports r where r.id = report_id and r.circle_id = doctor_notes.circle_id));
create policy doctor_notes_update on public.doctor_notes for update to authenticated
  using (author_user_id = auth.uid() and public.is_circle_member(circle_id, array['doctor']))
  with check (author_user_id = auth.uid());
create policy doctor_notes_delete on public.doctor_notes for delete to authenticated
  using (author_user_id = auth.uid() and public.is_circle_member(circle_id, array['doctor']));
grant select on public.doctor_notes to authenticated;
grant insert (circle_id, report_id, text) on public.doctor_notes to authenticated;
grant update (text) on public.doctor_notes to authenticated;
grant delete on public.doctor_notes to authenticated;

-- Audit: who added or removed a note, never its text.
create or replace function public.audit_doctor_notes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  perform public.write_audit((r ->> 'circle_id')::uuid, 'doctor_notes.' || lower(tg_op), 'doctor_notes', (r ->> 'id')::uuid,
    jsonb_build_object('report_id', r -> 'report_id'));
  return null;
end;
$$;
create trigger audit_doctor_notes after insert or update or delete on public.doctor_notes
  for each row execute function public.audit_doctor_notes();
revoke all on function public.audit_doctor_notes() from public, anon, authenticated;

-- The numbers of one period. Only counts; the keys are fixed and tested (§10 checklist).
create or replace function public.report_data(p_circle_id uuid, p_start date, p_end date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (
    select (p_start::timestamp at time zone 'Europe/Berlin') as t0, (p_end::timestamp at time zone 'Europe/Berlin') as t1
  ),
  h as (
    select hr.kind, hr.created_at from public.hint_requests hr, b
    where hr.circle_id = p_circle_id and hr.created_at >= b.t0 and hr.created_at < b.t1
  ),
  i as (
    select iv.started_at from public.interviews iv, b
    where iv.circle_id = p_circle_id and iv.started_at >= b.t0 and iv.started_at < b.t1
  ),
  m as (
    select me.confirmed_at from public.medication_events me, b
    where me.circle_id = p_circle_id and me.due_at >= b.t0 and me.due_at < b.t1 and me.due_at < now()
  ),
  a as (
    select ap.kind from public.appointments ap, b
    where ap.circle_id = p_circle_id and ap.starts_at >= b.t0 and ap.starts_at < b.t1 and ap.starts_at < now()
  )
  select jsonb_build_object(
    'days', p_end - p_start,
    'days_with_use', (select count(distinct d) from (
        select (created_at at time zone 'Europe/Berlin')::date d from h
        union select (started_at at time zone 'Europe/Berlin')::date from i) x),
    'hints', jsonb_build_object(
        'question', (select count(*) from h where kind = 'question'),
        'person',   (select count(*) from h where kind = 'person'),
        'evening',  (select count(*) from h where kind = 'evening')),
    'interviews', (select count(*) from i),
    'new_memories', (select count(*) from public.memories mm, b
                     where mm.circle_id = p_circle_id and mm.created_at >= b.t0 and mm.created_at < b.t1),
    'visits', (select count(*) from a where kind = 'visit'),
    'doctor_appointments', (select count(*) from a where kind = 'doctor'),
    'medications', jsonb_build_object(
        'recorded',  (select count(*) from m),
        'confirmed', (select count(*) from m where confirmed_at is not null))
  )
$$;
revoke all on function public.report_data(uuid, date, date) from public, anon, authenticated;

-- Creates or refreshes the reports of the last 4 weeks and 3 months (Monday / 1st, Europe/Berlin) and
-- returns them. Finished periods are frozen; the running one is recomputed. Each opening is audited.
create or replace function public.ensure_reports(p_circle_id uuid)
returns setof public.reports language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Berlin')::date;
  s date; e date; per text; k int;
begin
  if not public.can_read_reports(p_circle_id) then
    if public.is_circle_member(p_circle_id, array['doctor']) then raise exception 'consent_required' using errcode = '42501'; end if;
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  for per, k in select x.p, x.k from (values ('week', 0), ('week', 1), ('week', 2), ('week', 3), ('month', 0), ('month', 1), ('month', 2)) x(p, k) loop
    if per = 'week' then
      s := date_trunc('week', today)::date - 7 * k; e := s + 7;
    else
      s := (date_trunc('month', today) - make_interval(months => k))::date; e := (s + interval '1 month')::date;
    end if;
    insert into public.reports (circle_id, period, period_start, period_end, data)
    values (p_circle_id, per, s, e, public.report_data(p_circle_id, s, e))
    on conflict (circle_id, period, period_start) do update
      set data = excluded.data, updated_at = now()
      where public.reports.period_end > today - 1;  -- frozen once the period is over
  end loop;
  perform public.write_audit(p_circle_id, 'reports.opened', 'reports', null,
    jsonb_build_object('role', (select role from public.circle_members where circle_id = p_circle_id and user_id = auth.uid())));
  return query select * from public.reports where circle_id = p_circle_id order by period, period_start desc;
end;
$$;
revoke all on function public.ensure_reports(uuid) from public, anon;
grant execute on function public.ensure_reports(uuid) to authenticated;
