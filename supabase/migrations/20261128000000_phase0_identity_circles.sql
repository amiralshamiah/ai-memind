-- Phase 0: identity, circles, circle membership.
-- docs/SPEC.md §2, §3, §5. Every table has RLS. Consents, invites, guardianship and audit follow in phase 1.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  display_name text,
  locale       text not null default 'de',
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- circles
-- ---------------------------------------------------------------------------
create table public.circles (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  subject_user_id  uuid not null references auth.users on delete restrict,
  subject_name     text not null check (length(subject_name) between 1 and 120),
  nickname         text check (nickname is null or length(nickname) <= 60),
  birth_year       int check (birth_year is null or birth_year between 1900 and 2100),
  disease_stage    text not null default 'well'
                   check (disease_stage in ('well', 'early', 'moderate', 'advanced')),
  patient_pin_hash text,
  is_demo          bool not null default false
);
create index circles_subject_idx on public.circles (subject_user_id);

-- ---------------------------------------------------------------------------
-- circle_members
-- ---------------------------------------------------------------------------
create table public.circle_members (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  circle_id   uuid not null references public.circles on delete cascade,
  user_id     uuid not null references auth.users on delete cascade,
  role        text not null check (role in ('subject', 'family', 'doctor')),
  is_guardian bool not null default false,
  invited_by  uuid references auth.users on delete set null,
  joined_at   timestamptz,
  unique (circle_id, user_id),
  -- only family members can be guardians (§2)
  check (not is_guardian or role = 'family')
);
create index circle_members_user_idx on public.circle_members (user_id);
create index circle_members_circle_created_idx on public.circle_members (circle_id, created_at);
-- at most one guardian per circle
create unique index circle_members_one_guardian on public.circle_members (circle_id) where is_guardian;
-- exactly one subject membership per circle
create unique index circle_members_one_subject on public.circle_members (circle_id) where role = 'subject';

-- ---------------------------------------------------------------------------
-- Membership helpers (security definer so RLS policies do not recurse).
-- ---------------------------------------------------------------------------
create or replace function public.circle_role(p_circle_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select m.role from public.circle_members m
  where m.circle_id = p_circle_id and m.user_id = auth.uid()
$$;

create or replace function public.is_circle_member(p_circle_id uuid, p_roles text[] default null)
returns bool
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.circle_members m
    where m.circle_id = p_circle_id
      and m.user_id = auth.uid()
      and (p_roles is null or m.role = any (p_roles))
  )
$$;

revoke all on function public.circle_role(uuid) from public, anon;
revoke all on function public.is_circle_member(uuid, text[]) from public, anon;
grant execute on function public.circle_role(uuid) to authenticated;
grant execute on function public.is_circle_member(uuid, text[]) to authenticated;

-- Navigation: the circles the current user belongs to, with their role.
-- Doctors have no read access to circle settings (§3) but need the name of the person
-- whose reports they see, so this returns only the minimum.
create or replace function public.my_circles()
returns table (circle_id uuid, subject_name text, nickname text, disease_stage text, role text, is_guardian bool)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.subject_name, c.nickname,
         case when m.role = 'doctor' then null else c.disease_stage end,
         m.role, m.is_guardian
  from public.circle_members m
  join public.circles c on c.id = m.circle_id
  where m.user_id = auth.uid()
  order by c.subject_name
$$;
revoke all on function public.my_circles() from public, anon;
grant execute on function public.my_circles() to authenticated;

-- ---------------------------------------------------------------------------
-- Create a profile for every new auth user.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (user_id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles       enable row level security;
alter table public.circles        enable row level security;
alter table public.circle_members enable row level security;

-- Nothing is reachable without login.
revoke all on public.profiles, public.circles, public.circle_members from anon;

-- profiles: own row; display names of people who share a circle with me
-- (doctors only see their own profile and nobody sees theirs unless they share a non-doctor circle).
create policy profiles_select on public.profiles for select to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1
    from public.circle_members me
    join public.circle_members other on other.circle_id = me.circle_id
    where me.user_id = auth.uid()
      and me.role in ('subject', 'family')
      and other.user_id = profiles.user_id
  )
);
create policy profiles_update_own on public.profiles for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

-- circles: subject and family read (§3 "Circle settings": subject RW, family R, doctor —).
create policy circles_select on public.circles for select to authenticated
using (public.is_circle_member(id, array['subject', 'family']));
-- subject updates own circle. Guardian write access follows with guardianship in phase 1.
create policy circles_update_subject on public.circles for update to authenticated
using (public.is_circle_member(id, array['subject']))
with check (public.is_circle_member(id, array['subject']) and subject_user_id = auth.uid());

-- The PIN hash is never readable by clients, not even by the subject.
revoke select on public.circles from authenticated;
grant select (id, created_at, subject_user_id, subject_name, nickname, birth_year, disease_stage, is_demo)
  on public.circles to authenticated;
revoke update on public.circles from authenticated;
grant update (subject_name, nickname, birth_year, disease_stage) on public.circles to authenticated;

-- circle_members: subject and family see all members; a doctor sees only their own membership.
create policy circle_members_select on public.circle_members for select to authenticated
using (
  user_id = auth.uid()
  or public.is_circle_member(circle_id, array['subject', 'family'])
);
-- Inserts/updates/deletes of members happen through invites and guardian flows (phase 1).
revoke insert, update, delete on public.circle_members from authenticated;
revoke insert, delete on public.circles from authenticated;
revoke insert, delete on public.profiles from authenticated;
