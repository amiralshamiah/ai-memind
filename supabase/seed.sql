-- Demo circle "Peter Brandt". All people and data are fictitious (CLAUDE.md).
-- Demo logins (local only, magic link via Mailpit at http://127.0.0.1:54324):
--   peter.brandt@demo.memind.test    subject
--   julia.brandt@demo.memind.test    family (guardian candidate)
--   thomas.brandt@demo.memind.test   family
--   dr.keller@demo.memind.test       doctor

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       '', now(),
       '{"provider":"email","providers":["email"]}'::jsonb,
       jsonb_build_object('display_name', u.name), now(), now(), '', '', '', ''
from (values
  ('00000000-0000-4000-a000-000000000001'::uuid, 'peter.brandt@demo.memind.test',  'Peter Brandt'),
  ('00000000-0000-4000-a000-000000000002'::uuid, 'julia.brandt@demo.memind.test',  'Julia Brandt'),
  ('00000000-0000-4000-a000-000000000003'::uuid, 'thomas.brandt@demo.memind.test', 'Thomas Brandt'),
  ('00000000-0000-4000-a000-000000000004'::uuid, 'dr.keller@demo.memind.test',     'Dr. Sabine Keller')
) as u(id, email, name);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       now(), now(), now()
from auth.users u
where u.email like '%@demo.memind.test';

insert into public.circles (id, subject_user_id, subject_name, nickname, birth_year, disease_stage, is_demo)
values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001',
        'Peter Brandt', 'Peter', 1948, 'early', true);

insert into public.circle_members (circle_id, user_id, role, is_guardian, invited_by, joined_at) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'subject', false, null, now()),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000002', 'family',  true,  '00000000-0000-4000-a000-000000000001', now()),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000003', 'family',  false, '00000000-0000-4000-a000-000000000001', now()),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000004', 'doctor',  false, '00000000-0000-4000-a000-000000000001', now());

-- Phase 1: Peter's own consents (fictitious), guardian candidate Julia (not yet active).
insert into public.consent_events (circle_id, key, granted, actor_user_id, note) values
  ('00000000-0000-4000-b000-000000000001', 'core_storage',   true, '00000000-0000-4000-a000-000000000001', 'Beim Anlegen des Kreises erteilt'),
  ('00000000-0000-4000-b000-000000000001', 'family_access',  true, '00000000-0000-4000-a000-000000000001', null),
  ('00000000-0000-4000-b000-000000000001', 'doctor_reports', true, '00000000-0000-4000-a000-000000000001', null);

insert into public.guardianship (circle_id, guardian_user_id)
values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000002');

insert into public.sensitive_topics (circle_id, topic, mode, gentle_reply, created_by) values
  ('00000000-0000-4000-b000-000000000001', 'Tod seiner Frau Anna', 'gentle', 'Anna war dir sehr wichtig. Magst du mir etwas Schönes über sie erzählen?', '00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-b000-000000000001', 'Der Unfall 1979', 'never', 'Darüber sprechen wir heute nicht. Erzähl mir lieber von deinem Garten.', '00000000-0000-4000-a000-000000000001');

-- Demo PIN for leaving patient mode on Peter's device: 2468 (fictitious, local only).
update public.circles set patient_pin_hash = extensions.crypt('2468', extensions.gen_salt('bf', 8))
where id = '00000000-0000-4000-b000-000000000001';

-- Phase 2: Peter's close people (fictitious). Photos are added in the app; none are seeded.
insert into public.close_people (id, circle_id, name, relation, relation_group, life_status, is_minor, notes, created_by) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000001', 'Anna Brandt',   'Ehefrau',      'partner',    'deceased', false, 'Verheiratet 1972. Liebte Rosen.', '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-b000-000000000001', 'Julia Brandt',  'Tochter',      'family',     'living',   false, null, '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-c000-000000000003', '00000000-0000-4000-b000-000000000001', 'Thomas Brandt', 'Sohn',         'family',     'living',   false, null, '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-c000-000000000004', '00000000-0000-4000-b000-000000000001', 'Lena Brandt',   'Enkelin',      'family',     'living',   true,  'Tochter von Julia.', '00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-c000-000000000005', '00000000-0000-4000-b000-000000000001', 'Michael Weber', 'Schulfreund',  'friends',    'living',   false, 'Saß jeden Morgen neben Peter.', '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-c000-000000000006', '00000000-0000-4000-b000-000000000001', 'Ayşe Demir',    'Nachbarin',    'neighbours', 'living',   false, null, '00000000-0000-4000-a000-000000000003');
-- Julia and Thomas agreed (as if via their links); Ayşe declined; Michael and Lena (her parent) have not answered yet.
update public.close_people set consent_status = 'granted', consent_at = now()
  where id in ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-c000-000000000003');
update public.close_people set consent_status = 'declined', consent_at = now()
  where id = '00000000-0000-4000-c000-000000000006';

-- Phase 3: one earlier interview with memories (fictitious), so the coverage view and the library are not empty.
insert into public.interviews (id, circle_id, life_area, started_at, ended_at) values
  ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001', 'school', now() - interval '2 days', now() - interval '2 days' + interval '11 minutes');
insert into public.interview_turns (interview_id, circle_id, speaker, text, life_area) values
  ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001', 'ai', 'Woran erinnerst du dich, wenn du an deine Schulzeit denkst?', 'school'),
  ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001', 'subject', 'An die Volksschule in Bremen. Michael saß jeden Morgen neben mir und hat mir sein Butterbrot geschenkt.', 'school');
insert into public.memories (id, circle_id, title, summary, quote, place, when_text, life_area, feeling, intensity, source, source_user_id, interview_id, trust_tag) values
  ('00000000-0000-4000-e000-000000000001', '00000000-0000-4000-b000-000000000001', 'Michael und das Butterbrot',
   'In der Volksschule in Bremen saß Michael jeden Morgen neben Peter und schenkte ihm sein Butterbrot.',
   'Michael saß jeden Morgen neben mir und hat mir sein Butterbrot geschenkt.', 'Bremen', '1950er', 'school', 'dankbar', 0.6,
   'interview', '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-d000-000000000001', 'remember');
insert into public.memory_people (memory_id, person_id, circle_id) values
  ('00000000-0000-4000-e000-000000000001', '00000000-0000-4000-c000-000000000005', '00000000-0000-4000-b000-000000000001');

-- Phase 4: more of Peter's memories (fictitious) for the library, one hidden from family, one self-message.
insert into public.memories (circle_id, title, summary, quote, place, when_text, life_area, feeling, intensity, source, source_user_id, trust_tag, hidden_from_family, pinned) values
  ('00000000-0000-4000-b000-000000000001', 'Hochzeit mit Anna', 'Peter und Anna heirateten im Mai 1972 in der Stephanikirche in Bremen.', 'Anna trug ein Kleid, das ihre Mutter genäht hatte.', 'Bremen', '1972', 'family', 'glücklich', 0.9, 'subject', '00000000-0000-4000-a000-000000000001', 'remember', false, true),
  ('00000000-0000-4000-b000-000000000001', 'Erste Stelle bei der Werft', 'Mit 17 begann Peter eine Lehre als Schiffbauer bei der Werft in Vegesack.', 'Der Lärm in der Halle war ohrenbetäubend.', 'Vegesack', '1965', 'work', 'stolz', 0.7, 'subject', '00000000-0000-4000-a000-000000000001', 'remember', false, false),
  ('00000000-0000-4000-b000-000000000001', 'Sonntagsbraten bei Oma', 'Jeden Sonntag gab es bei der Großmutter Braten mit Rotkohl.', null, null, '1950er', 'taste', 'geborgen', 0.6, 'family', '00000000-0000-4000-a000-000000000002', 'told', false, false),
  ('00000000-0000-4000-b000-000000000001', 'Schulden nach dem Hausbau', 'Nach dem Hausbau hatte Peter Schulden und sprach mit niemandem darüber.', null, null, '1980', 'decisions', 'besorgt', 0.6, 'subject', '00000000-0000-4000-a000-000000000001', 'remember', true, false);
insert into public.self_messages (circle_id, title, transcript, hidden_from_family) values
  ('00000000-0000-4000-b000-000000000001', 'Für schwere Tage', 'Peter, du hast schon so viel geschafft. Atme ruhig und ruf Julia an.', true);

-- Phase 5: a "guess" memory that must never reach patient mode, and default patient settings.
insert into public.memories (circle_id, title, summary, quote, place, when_text, life_area, source, source_user_id, trust_tag) values
  ('00000000-0000-4000-b000-000000000001', 'Reise nach Paris', 'Vielleicht war Peter 1960 einmal in Paris, sicher ist das nicht.', null, 'Paris', '1960', 'homes', 'family', '00000000-0000-4000-a000-000000000003', 'guess');
insert into public.patient_settings (circle_id) values ('00000000-0000-4000-b000-000000000001');
-- Peter allowed AI processing in the demo (fictitious); needed for questions in patient mode.
insert into public.consent_events (circle_id, key, granted, actor_user_id) values
  ('00000000-0000-4000-b000-000000000001', 'ai_processing', true, '00000000-0000-4000-a000-000000000001');

-- Phase 6: medications and a visit (fictitious).
insert into public.medications (circle_id, name, dose, times, notes) values
  ('00000000-0000-4000-b000-000000000001', 'Blutdrucktablette', '1 Tablette', array['08:00'::time, '20:00'::time], 'Zum Frühstück und Abendessen'),
  ('00000000-0000-4000-b000-000000000001', 'Vitamin D', '1 Tropfen', array['08:00'::time], null);
insert into public.appointments (circle_id, title, kind, person_id, starts_at, notes, created_by) values
  ('00000000-0000-4000-b000-000000000001', 'Julia kommt zum Kaffee', 'visit', '00000000-0000-4000-c000-000000000002',
   date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin' + interval '1 day 15 hours', 'Bringt Kuchen mit', '00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-b000-000000000001', 'Termin bei Dr. Keller', 'doctor', null,
   date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin' + interval '3 days 10 hours', null, '00000000-0000-4000-a000-000000000002');

-- Phase 7: personality constitution (fictitious). One memory as evidence, rules in every status.
insert into public.memories (id, circle_id, title, summary, quote, place, when_text, life_area, feeling, intensity, source, source_user_id, trust_tag) values
  ('00000000-0000-4000-e000-000000000002', '00000000-0000-4000-b000-000000000001', 'Witz vor der Gesellenprüfung',
   'Vor der Gesellenprüfung erzählte Peter den anderen Lehrlingen einen Witz, damit alle ruhiger wurden.',
   'Wenn ich nervös bin, erzähle ich erst mal einen Witz.', 'Vegesack', '1968', 'work', 'aufgeregt', 0.6,
   'subject', '00000000-0000-4000-a000-000000000001', 'remember'),
  ('00000000-0000-4000-e000-000000000003', '00000000-0000-4000-b000-000000000001', 'Samstags in der Werkstatt',
   'Samstags reparierte Peter in seiner Werkstatt Fahrräder für die Nachbarskinder, ohne Geld dafür zu nehmen.',
   'Wer was kaputt hatte, kam zu mir in die Werkstatt.', 'Bremen-Nord', '1980er', 'habits', 'zufrieden', 0.5,
   'subject', '00000000-0000-4000-a000-000000000001', 'remember');
insert into public.constitution_rules (circle_id, text, evidence_memory_ids, status, source, note, reviewed_at, reviewed_by) values
  ('00000000-0000-4000-b000-000000000001', 'Beginnt mit einem Witz, wenn er nervös ist.', array['00000000-0000-4000-e000-000000000002'::uuid],
   'confirmed', 'ai', null, now() - interval '10 days', '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-b000-000000000001', 'Spricht über Sorgen lieber mit niemandem.', '{}',
   'not_always', 'ai', 'Mit Julia schon.', now() - interval '10 days', '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-b000-000000000001', 'Mag keine großen Feiern.', '{}',
   'rejected', 'ai', null, now() - interval '10 days', '00000000-0000-4000-a000-000000000001');
insert into public.constitution_rules (circle_id, text, evidence_memory_ids) values
  ('00000000-0000-4000-b000-000000000001', 'Hilft anderen gern, ohne etwas dafür zu wollen.', array['00000000-0000-4000-e000-000000000003'::uuid]),
  ('00000000-0000-4000-b000-000000000001', 'Ist stolz auf ehrliche Handarbeit.',
   array['00000000-0000-4000-e000-000000000003'::uuid]);

-- Phase 9: some past use (fictitious), so the usage reports are not empty.
insert into public.hint_requests (circle_id, kind, question_text, level, max_level, steps, status, created_at, closed_at)
select '00000000-0000-4000-b000-000000000001', k, case when k = 'question' then 'Demo-Frage' else null end, 2, 5, '[]'::jsonb, 'closed',
       now() - make_interval(days => d, hours => 3), now() - make_interval(days => d, hours => 3) + interval '2 minutes'
from (values ('question', 2), ('question', 3), ('person', 3), ('evening', 4), ('question', 6), ('evening', 9), ('person', 12)) x(k, d);
insert into public.appointments (circle_id, title, kind, person_id, starts_at, created_by) values
  ('00000000-0000-4000-b000-000000000001', 'Thomas zum Mittagessen', 'visit', null, now() - interval '5 days', '00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-b000-000000000001', 'Julia zum Spaziergang', 'visit', '00000000-0000-4000-c000-000000000002', now() - interval '2 days', '00000000-0000-4000-a000-000000000002');
insert into public.medication_events (circle_id, medication_id, due_at, confirmed_at)
select m.circle_id, m.id, (current_date - d) + interval '8 hours', case when d % 4 = 0 then null else (current_date - d) + interval '8 hours 10 minutes' end
from public.medications m, generate_series(1, 10) d
where m.circle_id = '00000000-0000-4000-b000-000000000001' and m.name = 'Blutdrucktablette';

-- Phase 10: Peter's will and sealed messages (fictitious).
insert into public.consent_events (circle_id, key, granted, actor_user_id) values
  ('00000000-0000-4000-b000-000000000001', 'legacy', true, '00000000-0000-4000-a000-000000000001');
insert into public.legacy_wills (circle_id, option, allowed_user_ids, twin_months, note, confirmed_at) values
  ('00000000-0000-4000-b000-000000000001', 'twin', array['00000000-0000-4000-a000-000000000002'::uuid], 12,
   'Julia darf noch ein Jahr mit meiner KI-Kopie sprechen. Danach soll alles archiviert bleiben.', now() - interval '20 days');
insert into public.sealed_messages (id, circle_id, kind, recipient_user_id, recipient_name, title, open_on, occasion, text) values
  ('00000000-0000-4000-5000-000000000001', '00000000-0000-4000-b000-000000000001', 'date', '00000000-0000-4000-a000-000000000002', null,
   'Zu deinem Geburtstag', (current_date - 1), null, 'Liebe Julia, alles Gute! Ich bin so stolz auf dich. Dein Papa.'),
  ('00000000-0000-4000-5000-000000000002', '00000000-0000-4000-b000-000000000001', 'date', '00000000-0000-4000-a000-000000000002', null,
   'Für Weihnachten 2027', '2027-12-24', null, 'Liebe Julia, frohe Weihnachten. Denk an den Baum im Garten.'),
  ('00000000-0000-4000-5000-000000000003', '00000000-0000-4000-b000-000000000001', 'occasion', '00000000-0000-4000-a000-000000000003', null,
   'Wenn du Vater wirst', null, 'Geburt seines ersten Kindes', 'Lieber Thomas, jetzt weißt du, wie es sich anfühlt.'),
  ('00000000-0000-4000-5000-000000000004', '00000000-0000-4000-b000-000000000001', 'after_death', null, null,
   'An meine Familie', null, null, 'Seid nicht zu lange traurig. Trinkt einen Kaffee auf mich.');

-- PROTOTYP Begleitmodus (fictitious): switched on for Peter, with a few entries from today's protocol.
update public.patient_settings set ambient_enabled = true where circle_id = '00000000-0000-4000-b000-000000000001';
insert into public.ambient_segments (circle_id, kind, at, transcript, is_question, people) values
  ('00000000-0000-4000-b000-000000000001', 'speech', now() - interval '3 hours', 'Ich lege meine Brille auf das Sideboard neben das grüne Buch.', false, '{}'),
  ('00000000-0000-4000-b000-000000000001', 'presence', now() - interval '90 minutes', null, false, array['00000000-0000-4000-c000-000000000002'::uuid]),
  ('00000000-0000-4000-b000-000000000001', 'speech', now() - interval '85 minutes', 'Schön, dass du da bist, Julia. Wollen wir Kaffee trinken?', false, '{}');
