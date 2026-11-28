-- Phase 1: consents, guardianship, invites, sensitive topics, audit, patient PIN, deletion log.
-- docs/SPEC.md §3, §5, §6, §9. Decisions (2026-11-28, confirmed by product owner):
--   * AI provider: mock provider for now; no data leaves the system (docs/processors.md).
--   * Revoking core_storage locks the circle (no processing, no new data); data stays until a full delete.
--   * Guardian may only revoke, or grant keys the subject granted themselves or explicitly allowed
--     in "Entscheidungen für später" (keys guardian_may_grant.<key>).
--   * Guardianship activation: a doctor who is a member of the circle + one other family member.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Consent keys (§6.1). Embedding dimension is fixed at 1024 (EMBEDDING_DIM in
-- supabase/functions/_shared/ai/config.ts must match).
-- ---------------------------------------------------------------------------
create or replace function public.consent_keys()
returns text[] language sql immutable as $$
  select array['core_storage', 'ai_processing', 'interviews_audio', 'audio_keep',
               'voice_clone', 'family_access', 'doctor_reports', 'legacy']
$$;

create or replace function public.is_valid_consent_key(p_key text)
returns bool language sql immutable as $$
  select p_key = any (public.consent_keys())
      or (p_key like 'guardian_may_grant.%' and substr(p_key, 20) = any (public.consent_keys()))
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.consent_events (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default clock_timestamp(),
  circle_id     uuid not null references public.circles on delete cascade,
  key           text not null check (public.is_valid_consent_key(key)),
  granted       bool not null,
  actor_user_id uuid references auth.users on delete set null,
  on_behalf     bool not null default false,
  note          text check (note is null or length(note) <= 500)
);
create index consent_events_lookup_idx on public.consent_events (circle_id, key, created_at desc);
create index consent_events_circle_created_idx on public.consent_events (circle_id, created_at);

create view public.consents_current with (security_invoker = true) as
  select distinct on (circle_id, key)
         circle_id, key, granted, created_at as at, actor_user_id, on_behalf
  from public.consent_events
  order by circle_id, key, created_at desc, id desc;

create table public.guardianship (
  circle_id           uuid primary key references public.circles on delete cascade,
  created_at          timestamptz not null default now(),
  guardian_user_id    uuid not null references auth.users on delete cascade,
  active              bool not null default false,
  activated_at        timestamptz,
  doctor_confirmed_by uuid references auth.users on delete set null,
  doctor_confirmed_at timestamptz,
  family_confirmed_by uuid references auth.users on delete set null,
  family_confirmed_at timestamptz
);

create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  circle_id   uuid not null references public.circles on delete cascade,
  role        text not null check (role in ('family', 'doctor')),
  is_guardian bool not null default false, -- the guardian is chosen later among family members (§6.3)
  token_hash  text not null unique,
  email       text check (email is null or length(email) <= 320),
  expires_at  timestamptz not null,
  accepted_by uuid references auth.users on delete set null,
  accepted_at timestamptz,
  created_by  uuid references auth.users on delete set null
);
create index invites_circle_created_idx on public.invites (circle_id, created_at);

create table public.sensitive_topics (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  circle_id    uuid not null references public.circles on delete cascade,
  topic        text not null check (length(btrim(topic)) between 1 and 200),
  mode         text not null check (mode in ('never', 'gentle')),
  gentle_reply text check (gentle_reply is null or length(gentle_reply) <= 300),
  embedding    extensions.vector(1024),
  embedded     bool generated always as (embedding is not null) stored,
  created_by   uuid references auth.users on delete set null default auth.uid()
);
create index sensitive_topics_circle_created_idx on public.sensitive_topics (circle_id, created_at);

create table public.audit_log (
  id            uuid primary key default gen_random_uuid(),
  circle_id     uuid not null references public.circles on delete cascade,
  actor_user_id uuid references auth.users on delete set null,
  action        text not null,
  target_table  text,
  target_id     uuid,
  details       jsonb not null default '{}'::jsonb,
  at            timestamptz not null default clock_timestamp()
);
create index audit_log_circle_at_idx on public.audit_log (circle_id, at desc);

-- Brute-force protection for the patient PIN (no client access at all).
create table public.patient_pin_attempts (
  circle_id    uuid primary key references public.circles on delete cascade,
  failed       int not null default 0,
  locked_until timestamptz
);

-- The final entry of a full delete, stored outside the circle (§9.1): who, when, no content.
create table public.deletion_log (
  id          uuid primary key default gen_random_uuid(),
  deleted_at  timestamptz not null default now(),
  circle_ref  text not null,          -- sha256 of the circle id, not the id itself
  deleted_by  uuid,                   -- no FK: the record must survive the user's deletion
  actor_role  text not null check (actor_role in ('subject', 'guardian')),
  counts      jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- Helpers (security definer, used by policies and RPCs)
-- ---------------------------------------------------------------------------
create or replace function public.is_active_guardian(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.guardianship g
    join public.circle_members m on m.circle_id = g.circle_id and m.user_id = g.guardian_user_id
    where g.circle_id = p_circle_id and g.guardian_user_id = auth.uid()
      and g.active and m.role = 'family' and m.is_guardian
  )
$$;

create or replace function public.guardianship_active(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select coalesce((select active from public.guardianship where circle_id = p_circle_id), false)
$$;

create or replace function public.can_manage_circle(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select public.is_circle_member(p_circle_id, array['subject']) or public.is_active_guardian(p_circle_id)
$$;

create or replace function public.has_consent(p_circle_id uuid, p_key text)
returns bool language sql stable security definer set search_path = '' as $$
  select coalesce((
    select e.granted from public.consent_events e
    where e.circle_id = p_circle_id and e.key = p_key
    order by e.created_at desc, e.id desc limit 1
  ), false)
$$;

-- A circle is locked while core_storage is not granted (§6.1 decision above).
create or replace function public.circle_unlocked(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select public.has_consent(p_circle_id, 'core_storage')
$$;

-- Re-authentication (§9.1): the session must come from a sign-in in the last N minutes.
create or replace function public.auth_recent(p_minutes int default 10)
returns bool language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where (a ->> 'timestamp')::bigint >= extract(epoch from now() - make_interval(mins => p_minutes))
  )
$$;

-- Internal audit writer. Never granted to clients.
create or replace function public.write_audit(
  p_circle_id uuid, p_action text, p_target_table text, p_target_id uuid, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- During a cascaded full delete the circle is already gone: nothing to log into.
  if not exists (select 1 from public.circles where id = p_circle_id) then return; end if;
  insert into public.audit_log (circle_id, actor_user_id, action, target_table, target_id, details)
  values (p_circle_id, auth.uid(), p_action, p_target_table, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- Generic audit trigger: logs what changed, never content (§2 principle 5).
create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(coalesce(new, old));
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  details jsonb := '{}'::jsonb;
  cid uuid;
  tid uuid;
  verb text := lower(tg_op);
begin
  cid := case when tg_table_name = 'circles' then (r ->> 'id')::uuid else (r ->> 'circle_id')::uuid end;
  tid := case when tg_table_name = 'guardianship' then (r ->> 'circle_id')::uuid else (r ->> 'id')::uuid end;
  case tg_table_name
    when 'consent_events' then
      details := jsonb_build_object('key', r -> 'key', 'granted', r -> 'granted', 'on_behalf', r -> 'on_behalf');
      verb := case when (r ->> 'granted')::bool then 'granted' else 'revoked' end;
    when 'circle_members' then
      details := jsonb_build_object('user_id', r -> 'user_id', 'role', r -> 'role', 'is_guardian', r -> 'is_guardian');
    when 'invites' then
      details := jsonb_build_object('role', r -> 'role');
      if tg_op = 'UPDATE' and (r ->> 'accepted_by') is not null and (o ->> 'accepted_by') is null then verb := 'accepted'; end if;
    when 'guardianship' then
      details := jsonb_build_object('guardian_user_id', r -> 'guardian_user_id', 'active', r -> 'active',
        'doctor_confirmed', (r ->> 'doctor_confirmed_at') is not null,
        'family_confirmed', (r ->> 'family_confirmed_at') is not null);
    when 'sensitive_topics' then
      details := jsonb_build_object('mode', r -> 'mode');
      if tg_op = 'UPDATE' and (o ->> 'embedded') = 'false' and (r ->> 'embedded') = 'true'
         and (o ->> 'topic') = (r ->> 'topic') and (o ->> 'mode') = (r ->> 'mode') then
        return null; -- embedding write by the server: logged as an AI call instead
      end if;
    when 'circles' then
      -- names of changed fields only, never values (the PIN hash included)
      select jsonb_build_object('fields', coalesce(jsonb_agg(k), '[]'::jsonb)) into details
      from jsonb_object_keys(r) k where r -> k is distinct from o -> k;
      if (o ->> 'patient_pin_hash') is distinct from (r ->> 'patient_pin_hash') then verb := 'pin_set'; end if;
    else null;
  end case;
  perform public.write_audit(cid, tg_table_name || '.' || verb, tg_table_name, tid, details);
  return null;
end;
$$;

create trigger audit_consent_events after insert on public.consent_events for each row execute function public.audit_trigger();
create trigger audit_circle_members after insert or update or delete on public.circle_members for each row execute function public.audit_trigger();
create trigger audit_invites after insert or update or delete on public.invites for each row execute function public.audit_trigger();
create trigger audit_guardianship after insert or update or delete on public.guardianship for each row execute function public.audit_trigger();
create trigger audit_sensitive_topics after insert or update or delete on public.sensitive_topics for each row execute function public.audit_trigger();
create trigger audit_circles after update on public.circles for each row execute function public.audit_trigger();

-- Changing a topic's text invalidates its embedding.
create or replace function public.sensitive_topics_reset_embedding()
returns trigger language plpgsql as $$
begin
  if new.topic is distinct from old.topic then new.embedding := null; end if;
  return new;
end;
$$;
create trigger sensitive_topics_reset_embedding before update on public.sensitive_topics
  for each row execute function public.sensitive_topics_reset_embedding();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.consent_events      enable row level security;
alter table public.guardianship        enable row level security;
alter table public.invites             enable row level security;
alter table public.sensitive_topics    enable row level security;
alter table public.audit_log           enable row level security;
alter table public.patient_pin_attempts enable row level security;
alter table public.deletion_log        enable row level security;

revoke all on public.consent_events, public.guardianship, public.invites, public.sensitive_topics,
  public.audit_log, public.patient_pin_attempts, public.deletion_log, public.consents_current from anon;
revoke all on public.patient_pin_attempts, public.deletion_log from authenticated;

-- Consents: subject + family read (§3); writes only through set_consent().
create policy consent_events_select on public.consent_events for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
revoke insert, update, delete on public.consent_events from authenticated;
grant select on public.consents_current to authenticated;

-- Guardianship: subject, family and doctor read; writes through RPCs.
create policy guardianship_select on public.guardianship for select to authenticated
  using (public.is_circle_member(circle_id));
revoke insert, update, delete on public.guardianship from authenticated;

-- Invites: subject + family read (no token hash); managers delete (revoke); creation via create_invite().
create policy invites_select on public.invites for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
create policy invites_delete on public.invites for delete to authenticated
  using (public.can_manage_circle(circle_id) and accepted_by is null);
revoke all on public.invites from authenticated;
grant select (id, created_at, circle_id, role, is_guardian, email, expires_at, accepted_by, accepted_at, created_by)
  on public.invites to authenticated;
grant delete on public.invites to authenticated;

-- Sensitive topics: subject + family RW, doctor R (§3). No writes while locked. Embedding is server-only.
create policy sensitive_topics_select on public.sensitive_topics for select to authenticated
  using (public.is_circle_member(circle_id));
create policy sensitive_topics_insert on public.sensitive_topics for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject', 'family'])
              and public.circle_unlocked(circle_id) and created_by = auth.uid());
create policy sensitive_topics_update on public.sensitive_topics for update to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']) and public.circle_unlocked(circle_id))
  with check (public.is_circle_member(circle_id, array['subject', 'family']));
create policy sensitive_topics_delete on public.sensitive_topics for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
revoke all on public.sensitive_topics from authenticated;
grant select (id, created_at, circle_id, topic, mode, gentle_reply, embedded, created_by) on public.sensitive_topics to authenticated;
grant insert (circle_id, topic, mode, gentle_reply) on public.sensitive_topics to authenticated;
grant update (topic, mode, gentle_reply) on public.sensitive_topics to authenticated;
grant delete on public.sensitive_topics to authenticated;

-- Audit log: append-only. Subject + active guardian read all; others only their own actions (§3).
create policy audit_log_select on public.audit_log for select to authenticated
  using (
    public.can_manage_circle(circle_id)
    or (actor_user_id = auth.uid() and public.is_circle_member(circle_id))
  );
revoke insert, update, delete, truncate on public.audit_log from authenticated, anon;
grant select on public.audit_log to authenticated;

-- A doctor confirms the guardian (§6.3) and must see whom: only the guardian's display name.
create policy profiles_select_guardian_for_doctor on public.profiles for select to authenticated
  using (exists (
    select 1 from public.guardianship g
    where g.guardian_user_id = profiles.user_id and public.is_circle_member(g.circle_id, array['doctor'])
  ));

-- Circles: the active guardian may change settings too (§6.3).
create policy circles_update_guardian on public.circles for update to authenticated
  using (public.is_active_guardian(id)) with check (public.is_active_guardian(id));

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Create a circle for yourself. core_storage must be granted in the same step (§6.1).
create or replace function public.create_circle(
  p_subject_name text, p_nickname text, p_birth_year int, p_core_storage bool)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not coalesce(p_core_storage, false) then raise exception 'core_storage_required' using errcode = 'P0001'; end if;
  if exists (select 1 from public.circle_members where user_id = auth.uid() and role = 'subject') then
    raise exception 'already_subject' using errcode = 'P0001';
  end if;
  insert into public.circles (subject_user_id, subject_name, nickname, birth_year)
  values (auth.uid(), btrim(p_subject_name), nullif(btrim(coalesce(p_nickname, '')), ''), p_birth_year)
  returning id into cid;
  insert into public.circle_members (circle_id, user_id, role, joined_at) values (cid, auth.uid(), 'subject', now());
  insert into public.consent_events (circle_id, key, granted, actor_user_id, note)
  values (cid, 'core_storage', true, auth.uid(), 'Beim Anlegen des Kreises erteilt');
  return cid;
end;
$$;

-- Grant or revoke one consent (§6.1, §6.3).
create or replace function public.set_consent(p_circle_id uuid, p_key text, p_granted bool, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  is_subject bool := public.is_circle_member(p_circle_id, array['subject']);
  is_guardian bool := public.is_active_guardian(p_circle_id);
  active bool := public.guardianship_active(p_circle_id);
  allowance bool := p_key like 'guardian_may_grant.%';
  last_own bool;
  ev uuid;
begin
  if not public.is_valid_consent_key(p_key) then raise exception 'invalid_key' using errcode = 'P0001'; end if;
  if p_granted is null then raise exception 'invalid_value' using errcode = 'P0001'; end if;

  if is_subject and not active then
    null; -- the person decides while well
  elsif is_guardian then
    if allowance then raise exception 'subject_only' using errcode = '42501'; end if;
    if not public.auth_recent(10) then raise exception 'reauth_required' using errcode = '42501'; end if;
    if p_granted then
      -- no widening beyond what the subject granted, unless they allowed it (decisions for later)
      select e.granted into last_own from public.consent_events e
      where e.circle_id = p_circle_id and e.key = p_key and not e.on_behalf
      order by e.created_at desc, e.id desc limit 1;
      if not coalesce(last_own, false) and not public.has_consent(p_circle_id, 'guardian_may_grant.' || p_key) then
        raise exception 'not_allowed_by_subject' using errcode = '42501';
      end if;
    end if;
  else
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if p_granted and not allowance and p_key <> 'core_storage' and not public.circle_unlocked(p_circle_id) then
    raise exception 'circle_locked' using errcode = 'P0001';
  end if;

  insert into public.consent_events (circle_id, key, granted, actor_user_id, on_behalf, note)
  values (p_circle_id, p_key, p_granted, auth.uid(), is_guardian and not is_subject, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into ev;
  return ev;
end;
$$;

-- Subject picks (or clears) the guardian among family members while guardianship is not active.
create or replace function public.set_guardian(p_circle_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_circle_member(p_circle_id, array['subject']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if public.guardianship_active(p_circle_id) then raise exception 'guardianship_active' using errcode = 'P0001'; end if;
  if p_user_id is not null and not exists (
    select 1 from public.circle_members where circle_id = p_circle_id and user_id = p_user_id and role = 'family') then
    raise exception 'not_family_member' using errcode = 'P0001';
  end if;
  update public.circle_members set is_guardian = false where circle_id = p_circle_id and is_guardian;
  delete from public.guardianship where circle_id = p_circle_id;
  if p_user_id is not null then
    update public.circle_members set is_guardian = true where circle_id = p_circle_id and user_id = p_user_id;
    insert into public.guardianship (circle_id, guardian_user_id) values (p_circle_id, p_user_id);
  end if;
end;
$$;

-- Doctor (member of the circle) or a family member other than the guardian confirms (§6.3).
create or replace function public.confirm_guardianship(p_circle_id uuid)
returns bool language plpgsql security definer set search_path = '' as $$
declare g public.guardianship;
begin
  select * into g from public.guardianship where circle_id = p_circle_id for update;
  if not found then raise exception 'no_guardian' using errcode = 'P0001'; end if;
  if not (public.is_circle_member(p_circle_id, array['doctor'])
          or (public.is_circle_member(p_circle_id, array['family']) and auth.uid() <> g.guardian_user_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if g.active then return true; end if;
  if public.is_circle_member(p_circle_id, array['doctor']) then
    update public.guardianship set doctor_confirmed_by = auth.uid(), doctor_confirmed_at = now() where circle_id = p_circle_id;
  elsif public.is_circle_member(p_circle_id, array['family']) and auth.uid() <> g.guardian_user_id then
    update public.guardianship set family_confirmed_by = auth.uid(), family_confirmed_at = now() where circle_id = p_circle_id;
  else
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.guardianship set active = true, activated_at = now()
  where circle_id = p_circle_id and doctor_confirmed_at is not null and family_confirmed_at is not null
  returning * into g;
  return coalesce(g.active, false);
end;
$$;

create or replace function public.create_invite(p_circle_id uuid, p_role text, p_email text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare token text;
begin
  if not public.can_manage_circle(p_circle_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.circle_unlocked(p_circle_id) then raise exception 'circle_locked' using errcode = 'P0001'; end if;
  if p_role not in ('family', 'doctor') then raise exception 'invalid_role' using errcode = 'P0001'; end if;
  token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
  insert into public.invites (circle_id, role, token_hash, email, expires_at, created_by)
  values (p_circle_id, p_role, encode(extensions.digest(token, 'sha256'), 'hex'),
          nullif(btrim(coalesce(p_email, '')), ''), now() + interval '7 days', auth.uid());
  return token;
end;
$$;

-- What an invite page may show before login: only the role and the subject's first name (§9.3).
create or replace function public.invite_preview(p_token text)
returns table (role text, subject_first_name text, status text)
language sql stable security definer set search_path = '' as $$
  select i.role,
         split_part(coalesce(c.nickname, c.subject_name), ' ', 1),
         case when i.accepted_by is not null then 'used'
              when i.expires_at < now() then 'expired'
              else 'open' end
  from public.invites i join public.circles c on c.id = i.circle_id
  where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
$$;

create or replace function public.accept_invite(p_token text)
returns table (circle_id uuid, role text)
language plpgsql security definer set search_path = '' as $$
declare inv public.invites;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into inv from public.invites where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
  if not found then raise exception 'invite_not_found' using errcode = 'P0001'; end if;
  if inv.accepted_by is not null then raise exception 'invite_used' using errcode = 'P0001'; end if;
  if inv.expires_at < now() then raise exception 'invite_expired' using errcode = 'P0001'; end if;
  if exists (select 1 from public.circle_members m where m.circle_id = inv.circle_id and m.user_id = auth.uid()) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  insert into public.circle_members (circle_id, user_id, role, invited_by, joined_at)
  values (inv.circle_id, auth.uid(), inv.role, inv.created_by, now());
  update public.invites set accepted_by = auth.uid(), accepted_at = now() where id = inv.id;
  return query select inv.circle_id, inv.role;
end;
$$;

create or replace function public.remove_member(p_circle_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_circle(p_circle_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.circle_members where circle_id = p_circle_id and user_id = p_user_id and role = 'subject') then
    raise exception 'cannot_remove_subject' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.guardianship where circle_id = p_circle_id and guardian_user_id = p_user_id) then
    delete from public.guardianship where circle_id = p_circle_id;
  end if;
  delete from public.circle_members where circle_id = p_circle_id and user_id = p_user_id;
end;
$$;

create or replace function public.set_patient_pin(p_circle_id uuid, p_pin text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_circle(p_circle_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_pin !~ '^[0-9]{4,6}$' then raise exception 'invalid_pin' using errcode = 'P0001'; end if;
  update public.circles set patient_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)) where id = p_circle_id;
  delete from public.patient_pin_attempts where circle_id = p_circle_id;
end;
$$;

-- Checked on the patient's (subject's) own device to leave patient mode. 5 wrong tries → 5 minutes pause.
create or replace function public.verify_patient_pin(p_circle_id uuid, p_pin text)
returns bool language plpgsql security definer set search_path = '' as $$
declare h text; a public.patient_pin_attempts; ok bool;
begin
  if not public.is_circle_member(p_circle_id, array['subject']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into a from public.patient_pin_attempts where circle_id = p_circle_id;
  if a.locked_until is not null and a.locked_until > now() then raise exception 'pin_locked' using errcode = 'P0001'; end if;
  select patient_pin_hash into h from public.circles where id = p_circle_id;
  if h is null then raise exception 'no_pin' using errcode = 'P0001'; end if;
  ok := extensions.crypt(coalesce(p_pin, ''), h) = h;
  if ok then
    delete from public.patient_pin_attempts where circle_id = p_circle_id;
  else
    insert into public.patient_pin_attempts as t (circle_id, failed) values (p_circle_id, 1)
    on conflict (circle_id) do update set failed = t.failed + 1,
      locked_until = case when t.failed + 1 >= 5 then now() + interval '5 minutes' else null end;
    update public.patient_pin_attempts set failed = 0 where circle_id = p_circle_id and locked_until is not null;
  end if;
  return ok;
end;
$$;

-- Navigation now also tells the UI about guardianship, lock state and PIN.
drop function public.my_circles();
create function public.my_circles()
returns table (circle_id uuid, subject_name text, nickname text, disease_stage text, role text, is_guardian bool,
               guardianship_active bool, locked bool, has_patient_pin bool)
language sql stable security definer set search_path = '' as $$
  select c.id, c.subject_name, c.nickname,
         case when m.role = 'doctor' then null else c.disease_stage end,
         m.role, m.is_guardian,
         public.guardianship_active(c.id),
         not public.circle_unlocked(c.id),
         case when m.role = 'subject' or m.is_guardian then c.patient_pin_hash is not null else null end
  from public.circle_members m
  join public.circles c on c.id = m.circle_id
  where m.user_id = auth.uid()
  order by c.subject_name
$$;

-- Execute grants: clients only get the RPCs meant for them.
revoke all on function public.write_audit(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.audit_trigger() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'public.is_active_guardian(uuid)', 'public.guardianship_active(uuid)', 'public.can_manage_circle(uuid)',
    'public.has_consent(uuid, text)', 'public.circle_unlocked(uuid)', 'public.auth_recent(int)',
    'public.create_circle(text, text, int, bool)', 'public.set_consent(uuid, text, bool, text)',
    'public.set_guardian(uuid, uuid)', 'public.confirm_guardianship(uuid)',
    'public.create_invite(uuid, text, text)', 'public.accept_invite(text)', 'public.remove_member(uuid, uuid)',
    'public.set_patient_pin(uuid, text)', 'public.verify_patient_pin(uuid, text)', 'public.my_circles()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage: private buckets; objects live under "<circle_id>/..." (§9.1).
-- Fine-grained per-feature policies arrive with the features (phase 2: photos, phase 3: audio).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('photos', 'photos', false, 10485760), ('audio', 'audio', false, 52428800)
on conflict (id) do nothing;

create policy storage_photos_members on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject', 'family']));
create policy storage_photos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject', 'family'])
              and public.circle_unlocked(((storage.foldername(name))[1])::uuid));
create policy storage_audio_subject on storage.objects for select to authenticated
  using (bucket_id = 'audio' and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject']));
create policy storage_audio_write on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject'])
              and public.circle_unlocked(((storage.foldername(name))[1])::uuid));
