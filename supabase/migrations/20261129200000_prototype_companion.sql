-- PROTOTYP – nur intern (decision 2026-11-29): "Begleitmodus", the backup brain.
-- While patient mode is open the device records speech (as text), audio and camera photos of the
-- surroundings and recognises close people. The product owner decided to build this as an internal
-- prototype first and to run the legal evaluation (§ 201 StGB, GDPR Art. 9 biometrics, AI Act) before any
-- external use; see docs/prototype-companion.md. Off by default, switched on per circle.

-- settings -------------------------------------------------------------------
alter table public.patient_settings
  add column ambient_enabled bool not null default false,
  add column ambient_photo_seconds int not null default 60 check (ambient_photo_seconds between 15 and 600),
  add column ambient_keep_days int not null default 30 check (ambient_keep_days between 1 and 365);

-- memories made from the day's protocol
alter table public.memories drop constraint if exists memories_source_check;
alter table public.memories add constraint memories_source_check
  check (source in ('interview', 'subject', 'family', 'self_message', 'ambient'));

-- the day's protocol: speech (text), audio chunks, photos, presence of known people
create table public.ambient_segments (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  circle_id    uuid not null references public.circles on delete cascade,
  kind         text not null check (kind in ('speech', 'audio', 'photo', 'presence')),
  at           timestamptz not null default now(),
  transcript   text check (transcript is null or length(transcript) <= 4000),
  is_question  bool not null default false,
  storage_path text,
  people       uuid[] not null default '{}',
  description  text check (description is null or length(description) <= 2000),
  processed    bool not null default false,
  memory_id    uuid references public.memories on delete set null
);
create index ambient_segments_circle_at_idx on public.ambient_segments (circle_id, at desc);

alter table public.ambient_segments enable row level security;
revoke all on public.ambient_segments from anon, authenticated;
grant all on public.ambient_segments to service_role;
-- the device (subject's session) writes; subject and family read and may delete (prototype)
create policy ambient_select on public.ambient_segments for select to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
create policy ambient_insert on public.ambient_segments for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject']) and public.circle_unlocked(circle_id)
              and exists (select 1 from public.patient_settings s where s.circle_id = ambient_segments.circle_id and s.ambient_enabled));
create policy ambient_delete on public.ambient_segments for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family']));
grant select, delete on public.ambient_segments to authenticated;
grant insert (circle_id, kind, at, transcript, is_question, storage_path, people, description) on public.ambient_segments to authenticated;

-- photos of the surroundings live in the photos bucket under <circle>/ambient/...; family may view them
create policy storage_photos_ambient_insert_subject on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[2] = 'ambient'
              and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject']));

-- audit without content
create or replace function public.audit_ambient()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  if tg_op = 'UPDATE' then return null; end if; -- processing marks
  perform public.write_audit((r ->> 'circle_id')::uuid, 'ambient_segments.' || lower(tg_op), 'ambient_segments', (r ->> 'id')::uuid,
    jsonb_build_object('kind', r -> 'kind', 'people', jsonb_array_length(r -> 'people')));
  return null;
end;
$$;
create trigger audit_ambient after insert or update or delete on public.ambient_segments for each row execute function public.audit_ambient();
revoke all on function public.audit_ambient() from public, anon, authenticated;

-- retention: the nightly job removes rows older than ambient_keep_days (storage files via the function)
create or replace function public.ambient_expired(p_circle_id uuid)
returns table (id uuid, storage_path text) language sql stable security definer set search_path = '' as $$
  select a.id, a.storage_path from public.ambient_segments a
  join public.patient_settings s on s.circle_id = a.circle_id
  where a.circle_id = p_circle_id and a.at < now() - make_interval(days => s.ambient_keep_days)
$$;
revoke all on function public.ambient_expired(uuid) from public, anon, authenticated;
grant execute on function public.ambient_expired(uuid) to service_role;

-- the family may play the protocol's audio chunks (prototype; photos are already readable by members)
create policy storage_audio_ambient_family on storage.objects for select to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[2] = 'ambient'
         and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['family']));
