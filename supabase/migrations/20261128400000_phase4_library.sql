-- Phase 4: memory library (§5, §12): search, self-messages, embeddings for manual entries.
-- No table of an earlier phase changes shape; memories only gets a trigger (re-embed after a text edit).

create table public.self_messages (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  circle_id          uuid not null references public.circles on delete cascade,
  title              text not null check (length(btrim(title)) between 1 and 200),
  audio_path         text,
  transcript         text check (transcript is null or length(transcript) <= 8000),
  hidden_from_family bool not null default true,  -- self-messages are hidden from family by default (principle 4)
  check (audio_path is null or audio_path like circle_id::text || '/self/%')
);
create index self_messages_circle_created_idx on public.self_messages (circle_id, created_at);

alter table public.self_messages enable row level security;
revoke all on public.self_messages from anon, authenticated;

-- subject RW; family R only if not hidden and family_access granted (§3); doctor nothing.
create policy self_messages_select on public.self_messages for select to authenticated
  using (public.is_circle_member(circle_id, array['subject'])
         or (public.is_circle_member(circle_id, array['family']) and not hidden_from_family
             and public.has_consent(circle_id, 'family_access')));
create policy self_messages_insert on public.self_messages for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject']) and public.circle_unlocked(circle_id));
create policy self_messages_update on public.self_messages for update to authenticated
  using (public.is_circle_member(circle_id, array['subject']) and public.circle_unlocked(circle_id))
  with check (public.is_circle_member(circle_id, array['subject']));
create policy self_messages_delete on public.self_messages for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject']));
grant select, delete on public.self_messages to authenticated;
grant insert (id, circle_id, title, audio_path, transcript, hidden_from_family) on public.self_messages to authenticated;
grant update (title, transcript, hidden_from_family) on public.self_messages to authenticated;

-- Family may play a self-message recording only when the message itself is visible to them.
create policy storage_audio_self_family on storage.objects for select to authenticated
  using (bucket_id = 'audio' and exists (
    select 1 from public.self_messages s
    where s.audio_path = name and not s.hidden_from_family
      and public.is_circle_member(s.circle_id, array['family']) and public.has_consent(s.circle_id, 'family_access')));
create policy storage_audio_self_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[2] = 'self'
         and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject']));

create or replace function public.audit_self_messages()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.self_messages := coalesce(new, old);
begin
  perform public.write_audit(r.circle_id, 'self_messages.' || lower(tg_op), 'self_messages', r.id,
    jsonb_build_object('hidden_from_family', r.hidden_from_family, 'has_audio', r.audio_path is not null));
  return null;
end;
$$;
create trigger audit_self_messages after insert or update or delete on public.self_messages
  for each row execute function public.audit_self_messages();
revoke all on function public.audit_self_messages() from public, anon, authenticated;

-- A changed text invalidates the embedding; embed-memories computes it again.
create or replace function public.memories_reset_embedding()
returns trigger language plpgsql as $$
begin
  if (new.title, new.summary, new.quote) is distinct from (old.title, old.summary, old.quote) then new.embedding := null; end if;
  return new;
end;
$$;
create trigger memories_reset_embedding before update on public.memories
  for each row execute function public.memories_reset_embedding();

-- Hybrid search (§12 phase 4): semantic (cosine, only with an embedding) + German full text + substring.
-- Security definer because clients cannot read the embedding column; visibility is applied explicitly
-- with the same rule as the RLS policy (can_read_memory).
create or replace function public.search_memories(p_circle_id uuid, p_query text, p_embedding extensions.vector default null,
                                                  p_limit int default 20)
returns table (id uuid, score real)
language sql stable security definer set search_path = '' as $$
  with q as (select nullif(btrim(coalesce(p_query, '')), '') as text,
                    websearch_to_tsquery('german', coalesce(p_query, '')) as ts),
  candidates as (
    select m.id,
           case when p_embedding is not null and m.embedding is not null
                then 1 - (m.embedding operator(extensions.<=>) p_embedding) else 0 end as semantic,
           ts_rank(to_tsvector('german', concat_ws(' ', m.title, m.summary, m.quote, m.place, m.when_text, m.feeling)), q.ts) as fulltext,
           case when q.text is not null and concat_ws(' ', m.title, m.summary, m.quote, m.place) ilike '%' || q.text || '%' then 1 else 0 end as substring
    from public.memories m, q
    where m.circle_id = p_circle_id
      and public.can_read_memory(m.circle_id, m.hidden_from_family, m.source_user_id)
  )
  select c.id, (0.6 * c.semantic + 0.3 * least(c.fulltext * 10, 1) + 0.1 * c.substring)::real as score
  from candidates c
  where c.semantic > 0.15 or c.fulltext > 0 or c.substring > 0
  order by score desc
  limit least(greatest(p_limit, 1), 50)
$$;
revoke all on function public.search_memories(uuid, text, extensions.vector, int) from public, anon;
grant execute on function public.search_memories(uuid, text, extensions.vector, int) to authenticated, service_role;
