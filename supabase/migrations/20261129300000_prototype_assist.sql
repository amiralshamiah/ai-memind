-- PROTOTYP – nur intern: automatic conversation assist and object places (Begleitmodus, 2026-11-29).
-- Objects seen on photos ("Brille" → "auf dem Sideboard") and every automatic intervention are kept in the
-- day's protocol, so the family can follow what the system did.

alter table public.ambient_segments add column objects jsonb not null default '[]'::jsonb; -- [{name, place}]
alter table public.ambient_segments drop constraint ambient_segments_kind_check;
alter table public.ambient_segments add constraint ambient_segments_kind_check check (kind in ('speech', 'audio', 'photo', 'presence', 'assist'));
grant insert (objects) on public.ambient_segments to authenticated;

-- how long the patient gets to answer a question themselves before the quiet help starts
alter table public.patient_settings add column ambient_hesitation_seconds int not null default 4 check (ambient_hesitation_seconds between 2 and 20);
