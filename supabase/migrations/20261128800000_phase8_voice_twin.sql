-- Phase 8: voice profile (ElevenLabs clone, consent voice_clone) and the digital twin (§5, §6.1, §8.5).
-- Provider calls happen only in the Edge Function "voice" (§4). The database marks what must be deleted;
-- the function deletes the provider voice, the samples and then the row.

create table public.voice_profiles (
  circle_id         uuid primary key references public.circles on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  provider          text not null default 'elevenlabs',
  provider_voice_id text,
  consent_event_id  uuid references public.consent_events on delete set null,
  sample_paths      text[] not null default '{}',
  status            text not null default 'ready' check (status in ('ready', 'deleting', 'failed')),
  approved_at       timestamptz,          -- the subject said "Das bin ich" and allowed its use in hints
  game_yes          int not null default 0 check (game_yes >= 0),
  game_no           int not null default 0 check (game_no >= 0)
);

alter table public.voice_profiles enable row level security;
revoke all on public.voice_profiles from anon, authenticated;
-- §3: subject and active guardian read (and delete through the function); family, doctor, patient mode: none
create policy voice_profiles_select on public.voice_profiles for select to authenticated
  using (public.is_circle_member(circle_id, array['subject']) or public.is_active_guardian(circle_id));
grant select (circle_id, created_at, updated_at, provider, status, approved_at, game_yes, game_no) on public.voice_profiles to authenticated;
grant all on public.voice_profiles to service_role;

-- Revoking voice_clone stops use at once: the profile is marked for deletion in the same transaction (§6.1).
create or replace function public.voice_clone_revoked()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.key = 'voice_clone' and not new.granted then
    update public.voice_profiles set status = 'deleting', approved_at = null, updated_at = now()
    where circle_id = new.circle_id and status <> 'deleting';
  end if;
  return null;
end;
$$;
create trigger consent_voice_clone_revoked after insert on public.consent_events
  for each row execute function public.voice_clone_revoked();
revoke all on function public.voice_clone_revoked() from public, anon, authenticated;

-- May the cloned voice speak right now? Consent granted, voice ready, approved by the subject.
create or replace function public.voice_usable(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select public.has_consent(p_circle_id, 'voice_clone') and exists (
    select 1 from public.voice_profiles v
    where v.circle_id = p_circle_id and v.status = 'ready' and v.provider_voice_id is not null and v.approved_at is not null)
$$;
revoke all on function public.voice_usable(uuid) from public, anon;
grant execute on function public.voice_usable(uuid) to authenticated, service_role;

-- "Bin das ich?" (§12 phase 8): the subject hears the clone and answers; approval is a separate, explicit step.
create or replace function public.voice_game_answer(p_circle_id uuid, p_is_me bool)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_circle_member(p_circle_id, array['subject']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.voice_profiles set game_yes = game_yes + case when p_is_me then 1 else 0 end,
                                   game_no = game_no + case when p_is_me then 0 else 1 end, updated_at = now()
  where circle_id = p_circle_id and status = 'ready';
  if not found then raise exception 'no_voice' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.voice_game_answer(uuid, bool) from public, anon;
grant execute on function public.voice_game_answer(uuid, bool) to authenticated;

-- Only the subject allows the voice for hints (biometric, decided while well). Anyone who may manage can withdraw it.
create or replace function public.set_voice_approval(p_circle_id uuid, p_approved bool)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_approved and not public.is_circle_member(p_circle_id, array['subject']) then
    raise exception 'subject_only' using errcode = '42501';
  end if;
  if not p_approved and not (public.is_circle_member(p_circle_id, array['subject']) or public.is_active_guardian(p_circle_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_approved and not public.has_consent(p_circle_id, 'voice_clone') then
    raise exception 'consent_required' using errcode = '42501';
  end if;
  update public.voice_profiles set approved_at = case when p_approved then now() else null end, updated_at = now()
  where circle_id = p_circle_id and status = 'ready';
  if not found then raise exception 'no_voice' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.set_voice_approval(uuid, bool) from public, anon;
grant execute on function public.set_voice_approval(uuid, bool) to authenticated;

-- Audit: status changes, never the provider voice id or sample paths.
create or replace function public.audit_voice_profiles()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); o jsonb := to_jsonb(old); verb text := lower(tg_op);
begin
  if tg_op = 'UPDATE' then
    if (o ->> 'status') is distinct from (r ->> 'status') then verb := r ->> 'status';
    elsif (o ->> 'approved_at') is distinct from (r ->> 'approved_at') then
      verb := case when (r ->> 'approved_at') is null then 'approval_withdrawn' else 'approved' end;
    else return null; -- game counters, sample cleanup
    end if;
  end if;
  perform public.write_audit((r ->> 'circle_id')::uuid, 'voice_profiles.' || verb, 'voice_profiles', (r ->> 'circle_id')::uuid,
    jsonb_build_object('provider', r -> 'provider', 'samples', jsonb_array_length(r -> 'sample_paths')));
  return null;
end;
$$;
create trigger audit_voice_profiles after insert or update or delete on public.voice_profiles
  for each row execute function public.audit_voice_profiles();
revoke all on function public.audit_voice_profiles() from public, anon, authenticated;
