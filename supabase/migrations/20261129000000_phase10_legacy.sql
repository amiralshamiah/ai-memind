-- Phase 10: digital will, sealed messages, the "after death" flow, twin limits (§3, §5, §12 phase 10).
-- Principles: the person decides while well (will confirmed with a fresh sign-in); afterwards the chosen
-- guardian reports the death and two other members confirm; nothing is decided silently by the system.

-- ---------------------------------------------------------------------------
-- Digital will
create table public.legacy_wills (
  circle_id        uuid primary key references public.circles on delete cascade,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  option           text not null check (option in ('delete', 'archive', 'twin')),
  allowed_user_ids uuid[] not null default '{}',
  twin_months      int not null default 12 check (twin_months between 1 and 60),
  note             text check (note is null or length(note) <= 1000),
  confirmed_at     timestamptz
);

-- ---------------------------------------------------------------------------
-- Sealed messages: content readable only by the author, and by the recipients once open (§3).
create table public.sealed_messages (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  circle_id         uuid not null references public.circles on delete cascade,
  kind              text not null check (kind in ('date', 'occasion', 'after_death')),
  recipient_user_id uuid references auth.users on delete set null, -- null: everyone in the family
  recipient_name    text check (recipient_name is null or length(recipient_name) <= 120),
  title             text not null check (length(btrim(title)) between 1 and 200),
  open_on           date,
  occasion          text check (occasion is null or length(occasion) <= 200),
  text              text check (text is null or length(text) <= 20000),
  audio_path        text,
  released_at       timestamptz,  -- occasion happened / after death
  released_by       uuid references auth.users on delete set null,
  opened_at         timestamptz,  -- first opened by a recipient
  check ((kind = 'date') = (open_on is not null)),
  check (kind <> 'occasion' or occasion is not null),
  check (text is not null or audio_path is not null)
);
create index sealed_messages_circle_created_idx on public.sealed_messages (circle_id, created_at);

-- ---------------------------------------------------------------------------
-- Legacy state: the reported death and its confirmations; after that, how the will was applied.
create table public.legacy_state (
  circle_id         uuid primary key references public.circles on delete cascade,
  created_at        timestamptz not null default now(),
  status            text not null check (status in ('reported', 'confirmed')),
  reported_by       uuid references auth.users on delete set null,
  reported_at       timestamptz not null default now(),
  date_of_death     date not null,
  confirmations     jsonb not null default '[]'::jsonb, -- [{user_id, role, at}]
  confirmed_at      timestamptz,
  applied_option    text check (applied_option in ('delete', 'archive', 'twin')),
  applied_at        timestamptz,
  twin_until        timestamptz,
  delete_after      timestamptz
);

-- Twin limits (§12 phase 10): questions per user and day.
create table public.twin_usage (
  circle_id uuid not null references public.circles on delete cascade,
  user_id   uuid not null references auth.users on delete cascade,
  day       date not null,
  questions int not null default 0,
  primary key (circle_id, user_id, day)
);

alter table public.legacy_wills    enable row level security;
alter table public.sealed_messages enable row level security;
alter table public.legacy_state    enable row level security;
alter table public.twin_usage      enable row level security;
revoke all on public.legacy_wills, public.sealed_messages, public.legacy_state, public.twin_usage from anon, authenticated;
grant all on public.legacy_wills, public.sealed_messages, public.legacy_state, public.twin_usage to service_role;

-- helpers -------------------------------------------------------------------
create or replace function public.berlin_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Berlin')::date
$$;

create or replace function public.is_designated_guardian(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.circle_members m
                 where m.circle_id = p_circle_id and m.user_id = auth.uid() and m.role = 'family' and m.is_guardian)
$$;

create or replace function public.death_confirmed(p_circle_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.legacy_state where circle_id = p_circle_id and status = 'confirmed')
$$;

/** A sealed message is open: its date has come, or the occasion / the death released it. */
create or replace function public.sealed_is_open(s public.sealed_messages)
returns bool language sql stable set search_path = '' as $$
  select (s.kind = 'date' and s.open_on <= public.berlin_today()) or s.released_at is not null
$$;

create or replace function public.can_read_sealed(p_id uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sealed_messages s
    where s.id = p_id
      and (public.is_circle_member(s.circle_id, array['subject'])
           or (public.sealed_is_open(s) and public.is_circle_member(s.circle_id, array['family'])
               and (s.recipient_user_id = auth.uid() or s.recipient_user_id is null))))
$$;
revoke all on function public.is_designated_guardian(uuid), public.death_confirmed(uuid), public.can_read_sealed(uuid) from public, anon;
grant execute on function public.is_designated_guardian(uuid), public.death_confirmed(uuid), public.can_read_sealed(uuid) to authenticated, service_role;

-- policies -----------------------------------------------------------------
-- will: subject R W; guardian R (§3)
create policy legacy_wills_select on public.legacy_wills for select to authenticated
  using (public.is_circle_member(circle_id, array['subject']) or public.is_designated_guardian(circle_id));
grant select on public.legacy_wills to authenticated;

-- sealed messages: the author always; recipients only once open (Done when: unreadable before the date)
create policy sealed_messages_select on public.sealed_messages for select to authenticated using (public.can_read_sealed(id));
create policy sealed_messages_insert on public.sealed_messages for insert to authenticated
  with check (public.is_circle_member(circle_id, array['subject']) and public.circle_unlocked(circle_id) and released_at is null and opened_at is null
              and (recipient_user_id is null or exists (select 1 from public.circle_members m where m.circle_id = sealed_messages.circle_id
                                                         and m.user_id = recipient_user_id and m.role = 'family')));
create policy sealed_messages_update on public.sealed_messages for update to authenticated
  using (public.is_circle_member(circle_id, array['subject']) and released_at is null and opened_at is null)
  with check (public.is_circle_member(circle_id, array['subject']));
create policy sealed_messages_delete on public.sealed_messages for delete to authenticated
  using (public.is_circle_member(circle_id, array['subject']));
grant select, delete on public.sealed_messages to authenticated;
grant insert (id, circle_id, kind, recipient_user_id, recipient_name, title, open_on, occasion, text, audio_path) on public.sealed_messages to authenticated;
grant update (kind, recipient_user_id, recipient_name, title, open_on, occasion, text, audio_path) on public.sealed_messages to authenticated;

-- legacy state: every member sees whether a death was reported (needed to confirm or to show the archive)
create policy legacy_state_select on public.legacy_state for select to authenticated using (public.is_circle_member(circle_id));
grant select on public.legacy_state to authenticated;

create policy twin_usage_own on public.twin_usage for select to authenticated using (user_id = auth.uid());
grant select on public.twin_usage to authenticated;

-- Sealed audio: the recipients may play it once the message is open.
create policy storage_audio_sealed on storage.objects for select to authenticated
  using (bucket_id = 'audio' and exists (select 1 from public.sealed_messages s where s.audio_path = name and public.can_read_sealed(s.id)));
create policy storage_audio_sealed_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[2] = 'sealed'
         and public.is_circle_member(((storage.foldername(name))[1])::uuid, array['subject']));

-- Metadata of sealed messages without their content: for the subject and the designated guardian, who
-- releases occasion messages. Nobody else learns that a message exists before it opens.
create or replace function public.sealed_message_list(p_circle_id uuid)
returns table (id uuid, kind text, title text, recipient_user_id uuid, recipient_name text, open_on date, occasion text,
               released_at timestamptz, opened_at timestamptz, is_open bool, has_audio bool)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.title, s.recipient_user_id, s.recipient_name, s.open_on, s.occasion, s.released_at, s.opened_at,
         public.sealed_is_open(s), s.audio_path is not null
  from public.sealed_messages s
  where s.circle_id = p_circle_id
    and (public.is_circle_member(p_circle_id, array['subject']) or public.is_designated_guardian(p_circle_id))
  order by coalesce(s.open_on, '9999-12-31'::date), s.created_at
$$;
revoke all on function public.sealed_message_list(uuid) from public, anon;
grant execute on function public.sealed_message_list(uuid) to authenticated;

-- The occasion happened: the subject, or the designated guardian, releases the message.
create or replace function public.release_sealed_message(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.sealed_messages;
begin
  select * into s from public.sealed_messages where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not (public.is_circle_member(s.circle_id, array['subject']) or public.is_designated_guardian(s.circle_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if s.kind <> 'occasion' then raise exception 'not_occasion' using errcode = 'P0001'; end if;
  update public.sealed_messages set released_at = coalesce(released_at, now()), released_by = coalesce(released_by, auth.uid()) where id = p_id;
end;
$$;

-- A recipient opens the message: only once it is open, and only for themselves.
create or replace function public.open_sealed_message(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_read_sealed(p_id) or public.is_circle_member((select circle_id from public.sealed_messages where id = p_id), array['subject']) then
    return;
  end if;
  update public.sealed_messages set opened_at = coalesce(opened_at, now()) where id = p_id;
end;
$$;
revoke all on function public.release_sealed_message(uuid), public.open_sealed_message(uuid) from public, anon;
grant execute on function public.release_sealed_message(uuid), public.open_sealed_message(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The will: written and confirmed by the subject only, with a fresh sign-in (decided while well).
create or replace function public.save_will(p_circle_id uuid, p_option text, p_allowed uuid[], p_twin_months int, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare allowed uuid[] := coalesce(p_allowed, '{}');
begin
  if not public.is_circle_member(p_circle_id, array['subject']) then raise exception 'subject_only' using errcode = '42501'; end if;
  if not public.auth_recent(10) then raise exception 'reauth_required' using errcode = '42501'; end if;
  if not public.circle_unlocked(p_circle_id) then raise exception 'circle_locked' using errcode = 'P0001'; end if;
  if p_option not in ('delete', 'archive', 'twin') then raise exception 'invalid_option' using errcode = '22023'; end if;
  -- keeping data after death is what the consent "legacy" covers (§6.1)
  if p_option <> 'delete' and not public.has_consent(p_circle_id, 'legacy') then raise exception 'consent_required' using errcode = '42501'; end if;
  if p_option = 'twin' and cardinality(allowed) = 0 then raise exception 'twin_needs_people' using errcode = '22023'; end if;
  if exists (select 1 from unnest(allowed) u where not exists (
               select 1 from public.circle_members m where m.circle_id = p_circle_id and m.user_id = u and m.role = 'family')) then
    raise exception 'not_family_member' using errcode = '22023';
  end if;
  if public.death_confirmed(p_circle_id) then raise exception 'already_applied' using errcode = 'P0001'; end if;
  insert into public.legacy_wills (circle_id, option, allowed_user_ids, twin_months, note, confirmed_at)
  values (p_circle_id, p_option, case when p_option = 'twin' then allowed else '{}' end, coalesce(p_twin_months, 12), nullif(btrim(coalesce(p_note, '')), ''), now())
  on conflict (circle_id) do update set option = excluded.option, allowed_user_ids = excluded.allowed_user_ids,
    twin_months = excluded.twin_months, note = excluded.note, confirmed_at = now(), updated_at = now();
end;
$$;
revoke all on function public.save_will(uuid, text, uuid[], int, text) from public, anon;
grant execute on function public.save_will(uuid, text, uuid[], int, text) to authenticated;

-- ---------------------------------------------------------------------------
-- After death (Done when: guardian-triggered, two confirmations).
-- 1) the designated guardian reports the death (fresh sign-in)
create or replace function public.report_death(p_circle_id uuid, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_designated_guardian(p_circle_id) then raise exception 'guardian_only' using errcode = '42501'; end if;
  if not public.auth_recent(10) then raise exception 'reauth_required' using errcode = '42501'; end if;
  if p_date is null or p_date > public.berlin_today() then raise exception 'invalid_date' using errcode = '22023'; end if;
  if exists (select 1 from public.legacy_state where circle_id = p_circle_id) then raise exception 'already_reported' using errcode = 'P0001'; end if;
  insert into public.legacy_state (circle_id, status, reported_by, date_of_death) values (p_circle_id, 'reported', auth.uid(), p_date);
end;
$$;

-- The subject can always withdraw a report about themselves (a mistake or misuse must be reversible).
create or replace function public.withdraw_death_report(p_circle_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_circle_member(p_circle_id, array['subject']) or public.is_designated_guardian(p_circle_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from public.legacy_state where circle_id = p_circle_id and status = 'reported';
  if not found then raise exception 'nothing_to_withdraw' using errcode = 'P0001'; end if;
end;
$$;

-- Apply the will. Without a will the guardian decides later between archive and delete (never the system).
create or replace function public.apply_will(p_circle_id uuid, p_option text)
returns void language plpgsql security definer set search_path = '' as $$
declare w public.legacy_wills; opt text := p_option;
begin
  select * into w from public.legacy_wills where circle_id = p_circle_id and confirmed_at is not null;
  if found then opt := w.option; end if;
  if opt is null then return; end if;
  update public.legacy_state set
    applied_option = opt,
    applied_at = now(),
    twin_until = case when opt = 'twin' then now() + make_interval(months => w.twin_months) end,
    delete_after = case when opt = 'delete' then now() + interval '30 days' end
  where circle_id = p_circle_id;
end;
$$;
revoke all on function public.apply_will(uuid, text) from public, anon, authenticated;

-- 2) two confirmations by other members (family or doctor). On the second the death counts as confirmed:
--    after-death messages open, patient voice is deleted, the guardian takes over, the will is applied.
create or replace function public.confirm_death(p_circle_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare st public.legacy_state; my_role text; n int;
begin
  select * into st from public.legacy_state where circle_id = p_circle_id for update;
  if not found then raise exception 'nothing_reported' using errcode = 'P0001'; end if;
  if st.status = 'confirmed' then return 'confirmed'; end if;
  select role into my_role from public.circle_members where circle_id = p_circle_id and user_id = auth.uid();
  if my_role is null or my_role = 'subject' or auth.uid() = st.reported_by then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from jsonb_array_elements(st.confirmations) c where (c ->> 'user_id')::uuid = auth.uid()) then
    raise exception 'already_confirmed' using errcode = 'P0001';
  end if;
  update public.legacy_state set confirmations = confirmations || jsonb_build_array(jsonb_build_object('user_id', auth.uid(), 'role', my_role, 'at', now()))
  where circle_id = p_circle_id returning jsonb_array_length(confirmations) into n;
  if n < 2 then return 'reported'; end if;

  update public.legacy_state set status = 'confirmed', confirmed_at = now() where circle_id = p_circle_id;
  update public.sealed_messages set released_at = now() where circle_id = p_circle_id and kind = 'after_death' and released_at is null;
  update public.voice_profiles set status = 'deleting', approved_at = null where circle_id = p_circle_id; -- the function deletes it at the provider
  update public.guardianship set active = true, activated_at = coalesce(activated_at, now()) where circle_id = p_circle_id;
  perform public.apply_will(p_circle_id, null);
  return 'confirmed';
end;
$$;

-- Without a will: the guardian chooses archive or delete (a twin needs the person's own choice).
create or replace function public.choose_without_will(p_circle_id uuid, p_option text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_designated_guardian(p_circle_id) then raise exception 'guardian_only' using errcode = '42501'; end if;
  if not public.auth_recent(10) then raise exception 'reauth_required' using errcode = '42501'; end if;
  if p_option not in ('archive', 'delete') then raise exception 'invalid_option' using errcode = '22023'; end if;
  if not exists (select 1 from public.legacy_state where circle_id = p_circle_id and status = 'confirmed' and applied_option is null) then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;
  perform public.apply_will(p_circle_id, p_option);
end;
$$;
revoke all on function public.report_death(uuid, date), public.withdraw_death_report(uuid), public.confirm_death(uuid), public.choose_without_will(uuid, text) from public, anon;
grant execute on function public.report_death(uuid, date), public.withdraw_death_report(uuid), public.confirm_death(uuid), public.choose_without_will(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Twin access after death: only with the will "twin", for the allowed people, until twin_until.
create or replace function public.twin_access(p_circle_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.legacy_state where circle_id = p_circle_id and status = 'confirmed') then 'alive'
    when exists (select 1 from public.legacy_state s join public.legacy_wills w on w.circle_id = s.circle_id
                 where s.circle_id = p_circle_id and s.status = 'confirmed' and s.applied_option = 'twin'
                   and s.twin_until > now() and auth.uid() = any (w.allowed_user_ids)) then 'legacy'
    else 'closed' end
$$;
revoke all on function public.twin_access(uuid) from public, anon;
grant execute on function public.twin_access(uuid) to authenticated;

-- Counts one twin question; false when the daily limit is reached (§12 phase 10 "twin session limits").
create or replace function public.twin_take_question(p_circle_id uuid, p_limit int)
returns bool language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.twin_usage (circle_id, user_id, day, questions) values (p_circle_id, auth.uid(), public.berlin_today(), 1)
  on conflict (circle_id, user_id, day) do update set questions = public.twin_usage.questions + 1
  returning questions into n;
  if n > p_limit then
    update public.twin_usage set questions = p_limit where circle_id = p_circle_id and user_id = auth.uid() and day = public.berlin_today();
    return false;
  end if;
  return true;
end;
$$;
revoke all on function public.twin_access(uuid), public.twin_take_question(uuid, int) from public, anon;
grant execute on function public.twin_access(uuid), public.twin_take_question(uuid, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit: decisions and opening, never message text or titles.
create or replace function public.audit_legacy()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); o jsonb := to_jsonb(old); verb text := lower(tg_op); details jsonb := '{}'::jsonb;
begin
  case tg_table_name
    when 'legacy_wills' then
      details := jsonb_build_object('option', r -> 'option', 'allowed', jsonb_array_length(to_jsonb(r -> 'allowed_user_ids')), 'twin_months', r -> 'twin_months');
    when 'sealed_messages' then
      details := jsonb_build_object('kind', r -> 'kind', 'has_audio', (r ->> 'audio_path') is not null);
      if tg_op = 'UPDATE' then
        if (o ->> 'opened_at') is null and (r ->> 'opened_at') is not null then verb := 'opened';
        elsif (o ->> 'released_at') is null and (r ->> 'released_at') is not null then verb := 'released';
        end if;
      end if;
    when 'legacy_state' then
      details := jsonb_build_object('status', r -> 'status', 'confirmations', jsonb_array_length(r -> 'confirmations'), 'applied_option', r -> 'applied_option');
    else null;
  end case;
  perform public.write_audit((r ->> 'circle_id')::uuid, tg_table_name || '.' || verb, tg_table_name,
    coalesce((r ->> 'id')::uuid, (r ->> 'circle_id')::uuid), details);
  return null;
end;
$$;
create trigger audit_legacy_wills after insert or update or delete on public.legacy_wills for each row execute function public.audit_legacy();
create trigger audit_sealed_messages after insert or update or delete on public.sealed_messages for each row execute function public.audit_legacy();
create trigger audit_legacy_state after insert or update or delete on public.legacy_state for each row execute function public.audit_legacy();
revoke all on function public.audit_legacy() from public, anon, authenticated;
