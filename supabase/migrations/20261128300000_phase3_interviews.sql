-- Phase 3: biography interviews (§5, §7.1, §8.3) and the memories they produce.
-- Memories get their library UI in phase 4; the table and its RLS (§3) are defined here because interviews fill it.

create or replace function public.life_areas()
returns text[] language sql immutable as $$
  select array['childhood', 'family', 'school', 'work', 'friendships', 'homes', 'decisions', 'values', 'habits', 'taste']
$$;

create table public.interviews (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  circle_id       uuid not null references public.circles on delete cascade,
  life_area       text not null check (life_area = any (public.life_areas())),
  started_at      timestamptz not null default now(),
  ended_at        timestamptz,
  proposed_people jsonb not null default '[]'::jsonb  -- names found in the story, not yet close people (subject confirms)
);
create index interviews_circle_created_idx on public.interviews (circle_id, created_at);

create table public.interview_turns (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default clock_timestamp(),
  interview_id uuid not null references public.interviews on delete cascade,
  circle_id    uuid not null references public.circles on delete cascade,
  speaker      text not null check (speaker in ('ai', 'subject')),
  text         text check (text is null or length(text) <= 8000),
  life_area    text check (life_area is null or life_area = any (public.life_areas())),
  audio_path   text  -- only while audio_keep is granted; otherwise the audio is deleted after transcription
);
create index interview_turns_interview_idx on public.interview_turns (interview_id, created_at);
create index interview_turns_circle_created_idx on public.interview_turns (circle_id, created_at);

create table public.memories (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  circle_id          uuid not null references public.circles on delete cascade,
  title              text not null check (length(btrim(title)) between 1 and 200),
  summary            text check (summary is null or length(summary) <= 2000),
  quote              text check (quote is null or length(quote) <= 1000),
  place              text check (place is null or length(place) <= 200),
  when_text          text check (when_text is null or length(when_text) <= 100),
  life_area          text check (life_area is null or life_area = any (public.life_areas())),
  feeling            text check (feeling is null or length(feeling) <= 60),
  intensity          real check (intensity between 0 and 1),
  source             text not null check (source in ('interview', 'subject', 'family', 'self_message')),
  source_user_id     uuid references auth.users on delete set null,
  interview_id       uuid references public.interviews on delete set null,
  trust_tag          text not null check (trust_tag in ('remember', 'told', 'guess', 'unknown')),
  hidden_from_family bool not null default false,
  pinned             bool not null default false,
  repetitions        int not null default 0,
  last_recalled_at   timestamptz,
  strength           real not null default 1,
  archived           bool not null default false,
  embedding          extensions.vector(1024)
);
create index memories_circle_created_idx on public.memories (circle_id, created_at);
create index memories_embedding_idx on public.memories using hnsw (embedding extensions.vector_cosine_ops);

create table public.memory_people (
  memory_id uuid not null references public.memories on delete cascade,
  person_id uuid not null references public.close_people on delete cascade,
  circle_id uuid not null references public.circles on delete cascade,
  primary key (memory_id, person_id)
);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.interviews      enable row level security;
alter table public.interview_turns enable row level security;
alter table public.memories        enable row level security;
alter table public.memory_people   enable row level security;
revoke all on public.interviews, public.interview_turns, public.memories, public.memory_people from anon, authenticated;

-- Interviews + transcripts: subject R (writes through the interview function), active guardian R (§3).
create policy interviews_select on public.interviews for select to authenticated
  using (public.is_circle_member(circle_id, array['subject']) or public.is_active_guardian(circle_id));
create policy interview_turns_select on public.interview_turns for select to authenticated
  using (public.is_circle_member(circle_id, array['subject']) or public.is_active_guardian(circle_id));
grant select on public.interviews, public.interview_turns to authenticated;

-- Memories: subject RW; family and guardian read what is not hidden, only with family_access, and write their own (§3, §6.1).
create or replace function public.can_read_memory(p_circle_id uuid, p_hidden bool, p_source_user uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select public.is_circle_member(p_circle_id, array['subject'])
      or (public.is_circle_member(p_circle_id, array['family'])
          and (p_source_user = auth.uid()
               or (not p_hidden and public.has_consent(p_circle_id, 'family_access'))))
$$;
revoke all on function public.can_read_memory(uuid, bool, uuid) from public, anon;
grant execute on function public.can_read_memory(uuid, bool, uuid) to authenticated;

create policy memories_select on public.memories for select to authenticated
  using (public.can_read_memory(circle_id, hidden_from_family, source_user_id));
create policy memories_insert_subject on public.memories for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject']) and public.circle_unlocked(circle_id)
              and source = 'subject' and source_user_id = auth.uid() and trust_tag in ('remember', 'told', 'guess', 'unknown'));
create policy memories_insert_family on public.memories for insert to authenticated
  with check (public.is_circle_member(circle_id, array['family']) and public.circle_unlocked(circle_id)
              and source = 'family' and source_user_id = auth.uid() and trust_tag = 'told');
create policy memories_update on public.memories for update to authenticated
  using ((public.is_circle_member(circle_id, array['subject'])
          or (public.is_circle_member(circle_id, array['family']) and source_user_id = auth.uid()))
         and public.circle_unlocked(circle_id))
  with check (public.is_circle_member(circle_id, array['subject'])
              or (public.is_circle_member(circle_id, array['family']) and source_user_id = auth.uid() and trust_tag = 'told'));
create policy memories_delete on public.memories for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject'])
         or (public.is_circle_member(circle_id, array['family']) and source_user_id = auth.uid()));

grant select (id, created_at, circle_id, title, summary, quote, place, when_text, life_area, feeling, intensity, source,
              source_user_id, interview_id, trust_tag, hidden_from_family, pinned, repetitions, last_recalled_at, strength, archived)
  on public.memories to authenticated;
grant insert (circle_id, title, summary, quote, place, when_text, life_area, feeling, intensity, source, source_user_id,
              trust_tag, hidden_from_family) on public.memories to authenticated;
grant update (title, summary, quote, place, when_text, life_area, feeling, intensity, trust_tag, hidden_from_family, pinned)
  on public.memories to authenticated;
grant delete on public.memories to authenticated;

create policy memory_people_select on public.memory_people for select to authenticated
  using (exists (select 1 from public.memories m where m.id = memory_id
                 and public.can_read_memory(m.circle_id, m.hidden_from_family, m.source_user_id)));
-- (separate insert/delete policies: a "for all" policy would also widen SELECT)
create policy memory_people_insert on public.memory_people for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject', 'family'])
              and exists (select 1 from public.memories m where m.id = memory_id and m.circle_id = memory_people.circle_id
                          and public.can_read_memory(m.circle_id, m.hidden_from_family, m.source_user_id))
              and exists (select 1 from public.close_people p where p.id = person_id and p.circle_id = memory_people.circle_id));
create policy memory_people_delete on public.memory_people for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject', 'family'])
         and exists (select 1 from public.memories m where m.id = memory_id
                     and public.can_read_memory(m.circle_id, m.hidden_from_family, m.source_user_id)));
grant select, insert, delete on public.memory_people to authenticated;

-- Audit: what happened, never the story (§2 principle 5).
create or replace function public.audit_memories()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.memories := coalesce(new, old);
begin
  perform public.write_audit(r.circle_id, 'memories.' || lower(tg_op), 'memories', r.id,
    jsonb_build_object('source', r.source, 'trust_tag', r.trust_tag, 'life_area', r.life_area, 'hidden_from_family', r.hidden_from_family));
  return null;
end;
$$;
create trigger audit_memories after insert or update or delete on public.memories
  for each row execute function public.audit_memories();
revoke all on function public.audit_memories() from public, anon, authenticated;

-- Coverage per life area (§7.1): number of memories, for the subject's overview and the interview engine.
create or replace function public.life_area_coverage(p_circle_id uuid)
returns table (life_area text, memories int)
language sql stable security definer set search_path = '' as $$
  select a.area, coalesce(count(m.id), 0)::int
  from unnest(public.life_areas()) with ordinality a(area, ord)
  left join public.memories m on m.circle_id = p_circle_id and m.life_area = a.area and not m.archived
  where public.is_circle_member(p_circle_id, array['subject']) or public.is_active_guardian(p_circle_id)
  group by a.area, a.ord order by a.ord
$$;
revoke all on function public.life_area_coverage(uuid) from public, anon;
grant execute on function public.life_area_coverage(uuid) to authenticated;

-- The subject confirms a name from the story as a new close person and links it to the memories (§8.3).
create or replace function public.confirm_proposed_person(p_interview_id uuid, p_name text, p_relation_group text, p_relation text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.interviews; pid uuid; mids uuid[];
begin
  select * into i from public.interviews where id = p_interview_id;
  if not found or not public.is_circle_member(i.circle_id, array['subject']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.circle_unlocked(i.circle_id) then raise exception 'circle_locked' using errcode = 'P0001'; end if;
  select array_agg(x::uuid) into mids
  from jsonb_array_elements(i.proposed_people) p, jsonb_array_elements_text(p -> 'memory_ids') x
  where p ->> 'name' = p_name;
  if mids is null then raise exception 'not_proposed' using errcode = 'P0001'; end if;
  insert into public.close_people (circle_id, name, relation, relation_group, created_by)
  values (i.circle_id, p_name, nullif(btrim(coalesce(p_relation, '')), ''), coalesce(p_relation_group, 'other'), auth.uid())
  returning id into pid;
  insert into public.memory_people (memory_id, person_id, circle_id)
  select m, pid, i.circle_id from unnest(mids) m where exists (select 1 from public.memories where id = m)
  on conflict do nothing;
  update public.interviews set proposed_people = (
    select coalesce(jsonb_agg(p), '[]'::jsonb) from jsonb_array_elements(proposed_people) p where p ->> 'name' <> p_name
  ) where id = p_interview_id;
  return pid;
end;
$$;
create or replace function public.dismiss_proposed_person(p_interview_id uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.interviews;
begin
  select * into i from public.interviews where id = p_interview_id;
  if not found or not public.is_circle_member(i.circle_id, array['subject']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.interviews set proposed_people = (
    select coalesce(jsonb_agg(p), '[]'::jsonb) from jsonb_array_elements(proposed_people) p where p ->> 'name' <> p_name
  ) where id = p_interview_id;
end;
$$;
revoke all on function public.confirm_proposed_person(uuid, text, text, text) from public, anon;
grant execute on function public.confirm_proposed_person(uuid, text, text, text) to authenticated;
revoke all on function public.dismiss_proposed_person(uuid, text) from public, anon;
grant execute on function public.dismiss_proposed_person(uuid, text) to authenticated;

-- Audio of interviews lives under "<circle>/interviews/<interview>/..." and is only written by the subject.
