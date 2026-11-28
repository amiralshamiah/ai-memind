-- Phase 2: close people (§5, §6.2). Decisions (2026-11-28, product owner):
--   * Minors: the consent link is answered by a parent or legal guardian, who confirms and gives their name.
--   * Late people: marked "deceased", no link (GDPR does not cover the deceased; in Germany close relatives
--     decide about pictures, §22 KUG) → consent_status 'not_required'.
-- Until consent is granted (or not required), a person's photo is never shown in patient mode or used in hints.
-- Declining deletes the photo immediately (Edge Function person-consent: storage objects cannot be removed from SQL).

create table public.close_people (
  id                       uuid primary key default gen_random_uuid(),
  created_at               timestamptz not null default now(),
  circle_id                uuid not null references public.circles on delete cascade,
  name                     text not null check (length(btrim(name)) between 1 and 120),
  relation                 text check (relation is null or length(relation) <= 60),
  relation_group           text not null default 'other'
                           check (relation_group in ('partner', 'family', 'friends', 'neighbours', 'care', 'other')),
  life_status              text not null default 'living' check (life_status in ('living', 'deceased')),
  is_minor                 bool not null default false,
  photo_path               text,
  consent_status           text not null default 'pending'
                           check (consent_status in ('pending', 'granted', 'declined', 'not_required')),
  consent_token_hash       text unique,
  consent_token_expires_at timestamptz,
  consent_at               timestamptz,
  consent_decider_name     text check (consent_decider_name is null or length(consent_decider_name) <= 120),
  notes                    text check (notes is null or length(notes) <= 1000),
  knowledge_strength       real not null default 0,
  created_by               uuid references auth.users on delete set null default auth.uid(),
  check (not (life_status = 'deceased' and is_minor)),
  check (consent_status <> 'declined' or photo_path is null)
);
create index close_people_circle_created_idx on public.close_people (circle_id, created_at);

-- People in memories (phase 4 fills it); defined here because the FK targets close_people.
-- (memory_people follows with memories in phase 4.)

-- ---------------------------------------------------------------------------
-- Invariants the client cannot bypass
-- ---------------------------------------------------------------------------
create or replace function public.close_people_guard()
returns trigger language plpgsql as $$
begin
  if new.photo_path is not null and new.photo_path not like new.circle_id::text || '/people/' || new.id::text || '/%' then
    raise exception 'invalid_photo_path' using errcode = 'P0001';
  end if;
  if new.life_status = 'deceased' then
    new.consent_status := 'not_required';
    new.consent_token_hash := null;
    new.consent_token_expires_at := null;
    new.is_minor := false;
  elsif tg_op = 'UPDATE' and (
        old.life_status = 'deceased'          -- correction: living again → ask for consent
     or old.is_minor is distinct from new.is_minor) -- different person decides → ask again
  then
    new.consent_status := 'pending';
    new.consent_at := null;
    new.consent_decider_name := null;
    new.consent_token_hash := null;
    new.consent_token_expires_at := null;
  end if;
  if tg_op = 'UPDATE' and old.consent_status = 'declined' and new.consent_status = 'declined'
     and new.photo_path is not null then
    raise exception 'declined_no_photo' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger close_people_guard before insert or update on public.close_people
  for each row execute function public.close_people_guard();

-- Audit: no names or notes, only what changed in the consent state (§2 principle 5).
create or replace function public.audit_close_people()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.close_people := coalesce(new, old); verb text := lower(tg_op);
begin
  if tg_op = 'UPDATE' then
    if old.consent_status is distinct from new.consent_status then verb := 'consent_' || new.consent_status;
    elsif old.photo_path is distinct from new.photo_path then verb := case when new.photo_path is null then 'photo_removed' else 'photo_set' end;
    elsif old.consent_token_hash is distinct from new.consent_token_hash and new.consent_token_hash is not null then verb := 'consent_link_created';
    end if;
  end if;
  perform public.write_audit(r.circle_id, 'close_people.' || verb, 'close_people', r.id,
    jsonb_build_object('relation_group', r.relation_group, 'life_status', r.life_status, 'is_minor', r.is_minor,
                       'consent_status', r.consent_status));
  return null;
end;
$$;
create trigger audit_close_people after insert or update or delete on public.close_people
  for each row execute function public.audit_close_people();
revoke all on function public.audit_close_people() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- RLS: subject + family (incl. guardian) RW; doctor nothing (§3).
-- ---------------------------------------------------------------------------
alter table public.close_people enable row level security;
revoke all on public.close_people from anon, authenticated;

create policy close_people_select on public.close_people for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
create policy close_people_insert on public.close_people for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject', 'family']) and public.circle_unlocked(circle_id)
              and created_by = auth.uid());
create policy close_people_update on public.close_people for update to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']) and public.circle_unlocked(circle_id))
  with check (public.is_circle_member(circle_id, array['subject', 'family']));
create policy close_people_delete on public.close_people for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));

-- Consent state and token are server-only.
grant select (id, created_at, circle_id, name, relation, relation_group, life_status, is_minor, photo_path,
              consent_status, consent_token_expires_at, consent_at, consent_decider_name, notes, knowledge_strength, created_by)
  on public.close_people to authenticated;
grant insert (id, circle_id, name, relation, relation_group, life_status, is_minor, notes) on public.close_people to authenticated;
grant update (name, relation, relation_group, life_status, is_minor, notes, photo_path) on public.close_people to authenticated;
grant delete on public.close_people to authenticated;

-- Photos of declined people can never be stored again (check constraint), and only under the person's folder.
create policy storage_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject', 'family']));

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- New consent link for a living person: 30 days, single-use; a new link lets them change their decision (§6.2).
create or replace function public.create_person_consent_link(p_person_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare p public.close_people; token text;
begin
  select * into p from public.close_people where id = p_person_id;
  if not found or not public.is_circle_member(p.circle_id, array['subject', 'family']) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.circle_unlocked(p.circle_id) then raise exception 'circle_locked' using errcode = 'P0001'; end if;
  if p.life_status = 'deceased' then raise exception 'not_required' using errcode = 'P0001'; end if;
  token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
  update public.close_people
  set consent_token_hash = encode(extensions.digest(token, 'sha256'), 'hex'),
      consent_token_expires_at = now() + interval '30 days'
  where id = p_person_id;
  return token;
end;
$$;

-- What the consent page shows: the minimum to decide (§9.3).
create or replace function public.person_consent_preview(p_token text)
returns table (person_first_name text, subject_first_name text, relation text, is_minor bool,
               has_photo bool, current_status text, status text)
language sql stable security definer set search_path = '' as $$
  select split_part(p.name, ' ', 1),
         split_part(coalesce(c.nickname, c.subject_name), ' ', 1),
         p.relation, p.is_minor, p.photo_path is not null, p.consent_status,
         case when p.consent_token_expires_at < now() then 'expired' else 'open' end
  from public.close_people p join public.circles c on c.id = p.circle_id
  where p.consent_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
$$;

-- Records the decision. Called only by the Edge Function person-consent (service role), which also
-- deletes the photo on decline. Returns the old photo path so the function can delete it.
create or replace function public.apply_person_consent(p_token text, p_granted bool, p_decider_name text)
returns table (person_id uuid, circle_id uuid, photo_path text)
language plpgsql security definer set search_path = '' as $$
declare p public.close_people;
begin
  select * into p from public.close_people
  where consent_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
  if not found then raise exception 'link_not_found' using errcode = 'P0001'; end if;
  if p.consent_token_expires_at < now() then raise exception 'link_expired' using errcode = 'P0001'; end if;
  if p.is_minor and length(btrim(coalesce(p_decider_name, ''))) < 2 then
    raise exception 'guardian_name_required' using errcode = 'P0001';
  end if;
  update public.close_people t
  set consent_status = case when p_granted then 'granted' else 'declined' end,
      consent_at = now(),
      consent_decider_name = case when p.is_minor then btrim(p_decider_name) else null end,
      consent_token_hash = null,             -- single-use per decision
      consent_token_expires_at = null,
      photo_path = case when p_granted then t.photo_path else null end
  where t.id = p.id;
  return query select p.id, p.circle_id, p.photo_path;
end;
$$;

-- The only way patient mode (and later the hint engine) reads people: consent granted or not required (§6.2, §7.3).
create or replace function public.patient_people(p_circle_id uuid)
returns table (id uuid, name text, relation text, relation_group text, life_status text, photo_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.relation, p.relation_group, p.life_status, p.photo_path
  from public.close_people p
  where p.circle_id = p_circle_id
    and p.consent_status in ('granted', 'not_required')
    and public.is_circle_member(p_circle_id, array['subject'])
    and public.circle_unlocked(p_circle_id)
  order by case p.relation_group when 'partner' then 0 when 'family' then 1 when 'friends' then 2
                                 when 'neighbours' then 3 when 'care' then 4 else 5 end, p.name
$$;

revoke all on function public.create_person_consent_link(uuid) from public, anon;
grant execute on function public.create_person_consent_link(uuid) to authenticated;
revoke all on function public.person_consent_preview(text) from public;
grant execute on function public.person_consent_preview(text) to anon, authenticated;
revoke all on function public.apply_person_consent(text, bool, text) from public, anon, authenticated;
grant execute on function public.apply_person_consent(text, bool, text) to service_role;
revoke all on function public.patient_people(uuid) from public, anon;
grant execute on function public.patient_people(uuid) to authenticated;
