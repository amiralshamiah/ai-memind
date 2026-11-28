-- Phase 6: natural German in the daily summary (singular/plural, no "Besuch(e)").
create or replace function public.daily_summary(p_circle_id uuid, p_day date default (now() at time zone 'Europe/Berlin')::date)
returns public.daily_summaries
language plpgsql security definer set search_path = '' as $$
declare
  hints int; remembered int; visits int; meds_total int; meds_confirmed int; meds_missed int;
  txt text; row public.daily_summaries;
begin
  if not public.is_circle_member(p_circle_id, array['subject', 'family']) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform public.medication_day(p_circle_id, p_day);
  select count(*), count(*) filter (where remembered_at_level is not null) into hints, remembered
  from public.hint_requests where circle_id = p_circle_id and (created_at at time zone 'Europe/Berlin')::date = p_day;
  select count(*) into visits from public.appointments
  where circle_id = p_circle_id and kind = 'visit' and (starts_at at time zone 'Europe/Berlin')::date = p_day and starts_at <= now();
  select count(*), count(*) filter (where e.confirmed_at is not null),
         count(*) filter (where e.confirmed_at is null and e.due_at < now() - interval '60 minutes')
  into meds_total, meds_confirmed, meds_missed
  from public.medication_events e join public.medications m on m.id = e.medication_id
  where e.circle_id = p_circle_id and m.active and (e.due_at at time zone 'Europe/Berlin')::date = p_day;
  txt := case when hints = 0 then 'Keine Hinweise genutzt.'
              when hints = 1 then format('1 Hinweis genutzt%s.', case when remembered = 1 then ', selbst erinnert' else '' end)
              else format('%s Hinweise genutzt, %s davon selbst erinnert.', hints, remembered) end
         || ' ' || case when visits = 0 then 'Kein Besuch.' when visits = 1 then '1 Besuch.' else format('%s Besuche.', visits) end
         || case when meds_total = 0 then ''
                 else format(' Medikamente: %s von %s bestätigt', meds_confirmed, meds_total)
                      || case when meds_missed > 0 then format(', %s nicht bestätigt.', meds_missed) else '.' end end;
  insert into public.daily_summaries (circle_id, day, people_met, hints_used, text)
  values (p_circle_id, p_day, visits, hints, txt)
  on conflict (circle_id, day) do update set people_met = excluded.people_met, hints_used = excluded.hints_used, text = excluded.text
  returning * into row;
  return row;
end;
$$;

