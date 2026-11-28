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
