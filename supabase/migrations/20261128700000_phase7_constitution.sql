-- Phase 7: personality constitution (§5, §8.4).
-- Rules are proposed by the server (with evidence memory ids) and only the subject, or the active
-- guardian (flagged "on behalf", fresh sign-in), decides. The twin reads confirmed rules only.

create table public.constitution_rules (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  circle_id           uuid not null references public.circles on delete cascade,
  text                text not null check (length(btrim(text)) between 3 and 200),
  evidence_memory_ids uuid[] not null default '{}',
  status              text not null default 'proposed' check (status in ('proposed', 'confirmed', 'rejected', 'not_always')),
  source              text not null default 'ai' check (source in ('ai', 'subject')),
  note                text check (note is null or length(note) <= 300),
  reviewed_at         timestamptz,
  reviewed_by         uuid references auth.users on delete set null,
  on_behalf           bool not null default false,
  check ((status = 'proposed') = (reviewed_at is null))
);
create unique index constitution_rules_text_key on public.constitution_rules (circle_id, lower(btrim(text)));
create index constitution_rules_circle_status_idx on public.constitution_rules (circle_id, status);

-- Evidence must be memories of the same circle.
create or replace function public.constitution_rules_check_evidence()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.evidence_memory_ids := coalesce((select array_agg(distinct e) from unnest(new.evidence_memory_ids) e), '{}');
  if exists (select 1 from unnest(new.evidence_memory_ids) e
             where not exists (select 1 from public.memories m where m.id = e and m.circle_id = new.circle_id)) then
    raise exception 'evidence_not_in_circle' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger constitution_rules_check_evidence before insert or update of evidence_memory_ids, circle_id
  on public.constitution_rules for each row execute function public.constitution_rules_check_evidence();
revoke all on function public.constitution_rules_check_evidence() from public, anon, authenticated;

-- A deleted memory disappears from every rule's evidence (§1 principle 5: deletable).
create or replace function public.memories_drop_evidence()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.constitution_rules set evidence_memory_ids = array_remove(evidence_memory_ids, old.id)
  where circle_id = old.circle_id and old.id = any (evidence_memory_ids);
  return null;
end;
$$;
create trigger memories_drop_evidence after delete on public.memories for each row execute function public.memories_drop_evidence();
revoke all on function public.memories_drop_evidence() from public, anon, authenticated;

-- RLS (§3: subject R W, family R, guardian R; doctor and patient mode none).
alter table public.constitution_rules enable row level security;
revoke all on public.constitution_rules from anon, authenticated;
create policy constitution_rules_select on public.constitution_rules for select to authenticated
  using (public.is_circle_member(circle_id, array['subject'])
         or (public.is_circle_member(circle_id, array['family']) and public.has_consent(circle_id, 'family_access')));
create policy constitution_rules_delete on public.constitution_rules for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject']));
grant select, delete on public.constitution_rules to authenticated;
grant all on public.constitution_rules to service_role;
-- inserts by the server (proposals) and through add_constitution_rule; decisions through review_constitution_rule

-- Audit: status and who decided, never the rule text.
create or replace function public.audit_constitution_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); verb text := lower(tg_op);
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(old) ->> 'status') is not distinct from (r ->> 'status')
       and (to_jsonb(old) ->> 'note') is not distinct from (r ->> 'note') then
      return null; -- evidence cleanup after a memory delete: already audited there
    end if;
    verb := 'reviewed';
  end if;
  perform public.write_audit((r ->> 'circle_id')::uuid, 'constitution_rules.' || verb, 'constitution_rules', (r ->> 'id')::uuid,
    jsonb_build_object('status', r -> 'status', 'source', r -> 'source', 'on_behalf', r -> 'on_behalf',
                       'evidence', jsonb_array_length(to_jsonb(r -> 'evidence_memory_ids'))));
  return null;
end;
$$;
create trigger audit_constitution_rules after insert or update or delete on public.constitution_rules
  for each row execute function public.audit_constitution_rules();
revoke all on function public.audit_constitution_rules() from public, anon, authenticated;

-- The subject writes a rule in their own words: confirmed at once, no evidence needed.
create or replace function public.add_constitution_rule(p_circle_id uuid, p_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare rid uuid; t text := btrim(coalesce(p_text, ''));
begin
  if not public.is_circle_member(p_circle_id, array['subject']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.circle_unlocked(p_circle_id) then raise exception 'circle_locked' using errcode = 'P0001'; end if;
  if length(t) < 3 or length(t) > 200 then raise exception 'invalid_text' using errcode = '22023'; end if;
  insert into public.constitution_rules (circle_id, text, status, source, reviewed_at, reviewed_by)
  values (p_circle_id, t, 'confirmed', 'subject', now(), auth.uid())
  on conflict (circle_id, lower(btrim(text))) do nothing
  returning id into rid;
  if rid is null then raise exception 'duplicate_rule' using errcode = '23505'; end if;
  return rid;
end;
$$;
revoke all on function public.add_constitution_rule(uuid, text) from public, anon;
grant execute on function public.add_constitution_rule(uuid, text) to authenticated;

-- Decide on a rule. Subject always; the active guardian only flagged and after a fresh sign-in (§8.4, §9.1).
-- "proposed" puts a rule back on the review list.
create or replace function public.review_constitution_rule(p_rule_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.constitution_rules; is_subject bool; is_guardian bool;
begin
  select * into r from public.constitution_rules where id = p_rule_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  is_subject := public.is_circle_member(r.circle_id, array['subject']);
  is_guardian := public.is_active_guardian(r.circle_id);
  if not (is_subject or is_guardian) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not is_subject and not public.auth_recent(10) then raise exception 'reauth_required' using errcode = '42501'; end if;
  if not public.circle_unlocked(r.circle_id) then raise exception 'circle_locked' using errcode = 'P0001'; end if;
  if p_status not in ('proposed', 'confirmed', 'rejected', 'not_always') then raise exception 'invalid_status' using errcode = '22023'; end if;
  update public.constitution_rules set
    status = p_status,
    note = case when p_status = 'not_always' then nullif(btrim(coalesce(p_note, '')), '') else null end,
    reviewed_at = case when p_status = 'proposed' then null else now() end,
    reviewed_by = case when p_status = 'proposed' then null else auth.uid() end,
    on_behalf = (p_status <> 'proposed' and not is_subject)
  where id = p_rule_id;
end;
$$;
revoke all on function public.review_constitution_rule(uuid, text, text) from public, anon;
grant execute on function public.review_constitution_rule(uuid, text, text) to authenticated;

-- What the digital twin may use (§8.4): confirmed rules only. Invoker rights: RLS applies to callers.
create or replace function public.twin_constitution(p_circle_id uuid)
returns table (id uuid, text text)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.text from public.constitution_rules r
  where r.circle_id = p_circle_id and r.status = 'confirmed'
  order by r.reviewed_at, r.created_at
$$;
revoke all on function public.twin_constitution(uuid) from public, anon;
grant execute on function public.twin_constitution(uuid) to authenticated, service_role;

-- Weekly review (§12 phase 7): open proposals and when the last decision was made.
create or replace function public.constitution_review_state(p_circle_id uuid)
returns table (open_count int, last_reviewed_at timestamptz, review_due bool)
language sql stable security invoker set search_path = '' as $$
  select count(*) filter (where status = 'proposed')::int,
         max(reviewed_at),
         count(*) filter (where status = 'proposed') > 0
           and coalesce(max(reviewed_at) < now() - interval '7 days', true)
  from public.constitution_rules where circle_id = p_circle_id
$$;
revoke all on function public.constitution_review_state(uuid) from public, anon;
grant execute on function public.constitution_review_state(uuid) to authenticated;
