-- Phase 5: patient mode and hint ladder (§5, §7.2–7.5).

create table public.hint_requests (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  circle_id           uuid not null references public.circles on delete cascade,
  kind                text not null check (kind in ('question', 'person', 'evening')),
  question_text       text check (question_text is null or length(question_text) <= 500),
  person_id           uuid references public.close_people on delete set null,
  memory_id           uuid references public.memories on delete set null,
  level               int not null default 0,
  max_level           int not null default 5 check (max_level between 1 and 5),
  steps               jsonb not null default '[]'::jsonb,   -- full ladder, server-side; clients only get steps up to `level`
  status              text not null check (status in ('thinking', 'open', 'gentle', 'unknown', 'error', 'closed')),
  remembered_at_level int,
  matched_topic_id    uuid references public.sensitive_topics on delete set null,
  closed_at           timestamptz
);
create index hint_requests_circle_created_idx on public.hint_requests (circle_id, created_at);

create table public.review_queue (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  circle_id     uuid not null references public.circles on delete cascade,
  memory_id     uuid references public.memories on delete cascade,
  person_id     uuid references public.close_people on delete cascade,
  due_at        timestamptz not null,
  interval_days real not null,
  check (memory_id is not null or person_id is not null)
);
create unique index review_queue_memory_uq on public.review_queue (circle_id, memory_id) where memory_id is not null;
create unique index review_queue_person_uq on public.review_queue (circle_id, person_id) where person_id is not null;
create index review_queue_circle_created_idx on public.review_queue (circle_id, created_at);

-- Patient-mode settings the family may change (§7.3: wait 5–20 s between hints, default 8).
create table public.patient_settings (
  circle_id         uuid primary key references public.circles on delete cascade,
  created_at        timestamptz not null default now(),
  hint_wait_seconds int not null default 8 check (hint_wait_seconds between 5 and 20),
  read_aloud        bool not null default true
);

alter table public.hint_requests    enable row level security;
alter table public.review_queue     enable row level security;
alter table public.patient_settings enable row level security;
revoke all on public.hint_requests, public.review_queue, public.patient_settings from anon, authenticated;

-- Hint requests: subject (patient mode) and family R; writes only through the hints function (§3).
-- The full ladder (`steps`) is not readable by clients: the answer must not leak before its level.
create policy hint_requests_select on public.hint_requests for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
grant select (id, created_at, circle_id, kind, question_text, person_id, memory_id, level, max_level, status, remembered_at_level, closed_at)
  on public.hint_requests to authenticated;

create policy review_queue_select on public.review_queue for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
grant select on public.review_queue to authenticated;

create policy patient_settings_select on public.patient_settings for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
create policy patient_settings_write on public.patient_settings for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject', 'family']));
create policy patient_settings_update on public.patient_settings for update to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']))
  with check (public.is_circle_member(circle_id, array['subject', 'family']));
grant select, insert, update on public.patient_settings to authenticated;

create or replace function public.audit_hint_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or old.status is distinct from new.status then
    perform public.write_audit(new.circle_id, 'hint_requests.' || new.status, 'hint_requests', new.id,
      jsonb_build_object('kind', new.kind, 'level', new.level, 'remembered_at_level', new.remembered_at_level));
  end if;
  return null;
end;
$$;
create trigger audit_hint_requests after insert or update on public.hint_requests
  for each row execute function public.audit_hint_requests();
revoke all on function public.audit_hint_requests() from public, anon, authenticated;

-- Memory strength (§7.2): S = (1 + r) · (1 + e) · exp(-t / τ), τ = 30 days.
create or replace function public.memory_strength(p_repetitions int, p_intensity real, p_last timestamptz, p_created timestamptz)
returns real language sql immutable as $$
  select ((1 + coalesce(p_repetitions, 0)) * (1 + coalesce(p_intensity, 0.5))
          * exp(-greatest(0, extract(epoch from (now() - coalesce(p_last, p_created))) / 86400.0) / 30.0))::real
$$;
