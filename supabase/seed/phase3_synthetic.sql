-- Synthetic Phase 3 billing tenants. Load after phase2c_synthetic.sql and
-- after the Stripe billing migration. Uses @example.test emails only.
-- Passwords stay ChangeMe!12345 for login-capable users.

begin;

-- Existing seed tenants stay complimentary.
update public.tenant_billing
set status = 'comped',
    comped_reason = coalesce(comped_reason, 'Existing company before Phase 3'),
    plan_key = null,
    extra_seats = 0
where tenant_id in (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
);

-- ---------------------------------------------------------------------------
-- Trial Co (active trial)
-- ---------------------------------------------------------------------------
insert into public.tenants (id, subdomain, name, email, phone, status, plan)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  'trial-co',
  'Trial Co',
  'billing-trial@example.test',
  null,
  'active',
  'professional'
) on conflict (id) do nothing;

-- Trigger created trialing; keep it explicit for re-runs.
update public.tenant_billing
set status = 'trialing',
    trial_started_at = coalesce(trial_started_at, now()),
    trial_ends_at = now() + interval '14 days',
    plan_key = null,
    extra_seats = 0,
    stripe_customer_id = null,
    stripe_subscription_id = null,
    comped_reason = null
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111c1', 'authenticated', 'authenticated', 'master-trial@example.test',
   crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Trial Master"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111c2', 'authenticated', 'authenticated', 'pm-trial@example.test',
   crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Trial PM"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111c3', 'authenticated', 'authenticated', 'viewer1-trial@example.test',
   crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Trial Viewer 1"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111c4', 'authenticated', 'authenticated', 'viewer2-trial@example.test',
   crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Trial Viewer 2"}', now(), now(), '', '', '', '')
on conflict (id) do nothing;

insert into public.users (id, tenant_id, name, email, role, permissions, is_active) values
  ('11111111-1111-4111-8111-1111111111c1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'Trial Master', 'master-trial@example.test', 'master',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb, true),
  ('11111111-1111-4111-8111-1111111111c2', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'Trial PM', 'pm-trial@example.test', 'entry',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb, true),
  ('11111111-1111-4111-8111-1111111111c3', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'Trial Viewer 1', 'viewer1-trial@example.test', 'view',
   '{"version":2,"material":"read","labor":"read","equipment":"read","subcontractor":"read","others":"read","capLeases":"read","consumable":"read","invoices":"read","projects":"read","users":"none","employees":"none"}'::jsonb, true),
  ('11111111-1111-4111-8111-1111111111c4', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'Trial Viewer 2', 'viewer2-trial@example.test', 'view',
   '{"version":2,"material":"read","labor":"read","equipment":"read","subcontractor":"read","others":"read","capLeases":"read","consumable":"read","invoices":"read","projects":"read","users":"none","employees":"none"}'::jsonb, true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Expired Trial Co
-- ---------------------------------------------------------------------------
insert into public.tenants (id, subdomain, name, email, phone, status, plan)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  'expired-trial',
  'Expired Trial Co',
  'billing-expired@example.test',
  null,
  'active',
  'professional'
) on conflict (id) do nothing;

update public.tenant_billing
set status = 'trialing',
    trial_started_at = now() - interval '15 days',
    trial_ends_at = now() - interval '1 day',
    plan_key = null,
    extra_seats = 0,
    stripe_customer_id = null,
    stripe_subscription_id = null,
    comped_reason = null
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111d1', 'authenticated', 'authenticated', 'master-expired@example.test',
   crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Expired Master"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111d2', 'authenticated', 'authenticated', 'pm-expired@example.test',
   crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Expired PM"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111d3', 'authenticated', 'authenticated', 'viewer-expired@example.test',
   crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Expired Viewer"}', now(), now(), '', '', '', '')
on conflict (id) do nothing;

insert into public.users (id, tenant_id, name, email, role, permissions, is_active) values
  ('11111111-1111-4111-8111-1111111111d1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'Expired Master', 'master-expired@example.test', 'master',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb, true),
  ('11111111-1111-4111-8111-1111111111d2', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'Expired PM', 'pm-expired@example.test', 'entry',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb, true),
  ('11111111-1111-4111-8111-1111111111d3', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'Expired Viewer', 'viewer-expired@example.test', 'view',
   '{"version":2,"material":"read","labor":"read","equipment":"read","subcontractor":"read","others":"read","capLeases":"read","consumable":"read","invoices":"read","projects":"read","users":"none","employees":"none"}'::jsonb, true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Paid Team Co (active, team + 1 extra = 6 seats, 5 paid users)
-- ---------------------------------------------------------------------------
insert into public.tenants (id, subdomain, name, email, phone, status, plan)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
  'paid-team',
  'Paid Team Co',
  'billing-paid@example.test',
  null,
  'active',
  'professional'
) on conflict (id) do nothing;

update public.tenant_billing
set status = 'active',
    plan_key = 'team',
    extra_seats = 1,
    trial_started_at = now() - interval '20 days',
    trial_ends_at = now() - interval '6 days',
    stripe_customer_id = 'cus_test_paidteam',
    stripe_subscription_id = 'sub_test_paidteam',
    stripe_price_id = 'price_test_team',
    current_period_end = now() + interval '20 days',
    cancel_at_period_end = false,
    past_due_since = null,
    ended_at = null,
    comped_reason = null
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
)
select
  '00000000-0000-0000-0000-000000000000',
  ids.id,
  'authenticated',
  'authenticated',
  ids.email,
  crypt('ChangeMe!12345', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  json_build_object('name', ids.name)::jsonb,
  now(), now(), '', '', '', ''
from (values
  ('11111111-1111-4111-8111-1111111111e1'::uuid, 'master-paid@example.test', 'Paid Master'),
  ('11111111-1111-4111-8111-1111111111e2'::uuid, 'pm1-paid@example.test', 'Paid PM 1'),
  ('11111111-1111-4111-8111-1111111111e3'::uuid, 'pm2-paid@example.test', 'Paid PM 2'),
  ('11111111-1111-4111-8111-1111111111e4'::uuid, 'pm3-paid@example.test', 'Paid PM 3'),
  ('11111111-1111-4111-8111-1111111111e5'::uuid, 'pm4-paid@example.test', 'Paid PM 4'),
  ('11111111-1111-4111-8111-1111111111e6'::uuid, 'viewer1-paid@example.test', 'Paid Viewer 1'),
  ('11111111-1111-4111-8111-1111111111e7'::uuid, 'viewer2-paid@example.test', 'Paid Viewer 2'),
  ('11111111-1111-4111-8111-1111111111e8'::uuid, 'viewer3-paid@example.test', 'Paid Viewer 3')
) as ids(id, email, name)
on conflict (id) do nothing;

insert into public.users (id, tenant_id, name, email, role, permissions, is_active)
select
  ids.id,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
  ids.name,
  ids.email,
  ids.role,
  ids.permissions,
  true
from (values
  ('11111111-1111-4111-8111-1111111111e1'::uuid, 'Paid Master', 'master-paid@example.test', 'master',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb),
  ('11111111-1111-4111-8111-1111111111e2'::uuid, 'Paid PM 1', 'pm1-paid@example.test', 'entry',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb),
  ('11111111-1111-4111-8111-1111111111e3'::uuid, 'Paid PM 2', 'pm2-paid@example.test', 'entry',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb),
  ('11111111-1111-4111-8111-1111111111e4'::uuid, 'Paid PM 3', 'pm3-paid@example.test', 'entry',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb),
  ('11111111-1111-4111-8111-1111111111e5'::uuid, 'Paid PM 4', 'pm4-paid@example.test', 'entry',
   '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb),
  ('11111111-1111-4111-8111-1111111111e6'::uuid, 'Paid Viewer 1', 'viewer1-paid@example.test', 'view',
   '{"version":2,"material":"read","labor":"read","equipment":"read","subcontractor":"read","others":"read","capLeases":"read","consumable":"read","invoices":"read","projects":"read","users":"none","employees":"none"}'::jsonb),
  ('11111111-1111-4111-8111-1111111111e7'::uuid, 'Paid Viewer 2', 'viewer2-paid@example.test', 'view',
   '{"version":2,"material":"read","labor":"read","equipment":"read","subcontractor":"read","others":"read","capLeases":"read","consumable":"read","invoices":"read","projects":"read","users":"none","employees":"none"}'::jsonb),
  ('11111111-1111-4111-8111-1111111111e8'::uuid, 'Paid Viewer 3', 'viewer3-paid@example.test', 'view',
   '{"version":2,"material":"read","labor":"read","equipment":"read","subcontractor":"read","others":"read","capLeases":"read","consumable":"read","invoices":"read","projects":"read","users":"none","employees":"none"}'::jsonb)
) as ids(id, name, email, role, permissions)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Past Due Co
-- ---------------------------------------------------------------------------
insert into public.tenants (id, subdomain, name, email, phone, status, plan)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
  'past-due',
  'Past Due Co',
  'billing-pastdue@example.test',
  null,
  'active',
  'professional'
) on conflict (id) do nothing;

update public.tenant_billing
set status = 'past_due',
    plan_key = 'starter',
    extra_seats = 0,
    trial_started_at = now() - interval '30 days',
    trial_ends_at = now() - interval '16 days',
    stripe_customer_id = 'cus_test_pastdue',
    stripe_subscription_id = 'sub_test_pastdue',
    stripe_price_id = 'price_test_starter',
    current_period_end = now() + interval '10 days',
    past_due_since = now() - interval '2 days',
    cancel_at_period_end = false,
    ended_at = null,
    comped_reason = null
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6';

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
) values (
  '00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-1111111111f1', 'authenticated', 'authenticated', 'master-pastdue@example.test',
  crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Past Due Master"}', now(), now(), '', '', '', ''
) on conflict (id) do nothing;

insert into public.users (id, tenant_id, name, email, role, permissions, is_active) values (
  '11111111-1111-4111-8111-1111111111f1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6', 'Past Due Master', 'master-pastdue@example.test', 'master',
  '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb, true
) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Canceled Co
-- ---------------------------------------------------------------------------
insert into public.tenants (id, subdomain, name, email, phone, status, plan)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
  'canceled-co',
  'Canceled Co',
  'billing-canceled@example.test',
  null,
  'active',
  'professional'
) on conflict (id) do nothing;

update public.tenant_billing
set status = 'canceled',
    plan_key = 'starter',
    extra_seats = 0,
    trial_started_at = now() - interval '40 days',
    trial_ends_at = now() - interval '26 days',
    stripe_customer_id = 'cus_test_canceled',
    stripe_subscription_id = null,
    stripe_price_id = 'price_test_starter',
    current_period_end = now() - interval '10 days',
    cancel_at_period_end = false,
    past_due_since = null,
    ended_at = now() - interval '10 days',
    comped_reason = null
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7';

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
) values (
  '00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111170', 'authenticated', 'authenticated', 'master-canceled@example.test',
  crypt('ChangeMe!12345', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Canceled Master"}', now(), now(), '', '', '', ''
) on conflict (id) do nothing;

insert into public.users (id, tenant_id, name, email, role, permissions, is_active) values (
  '11111111-1111-4111-8111-111111111170', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7', 'Canceled Master', 'master-canceled@example.test', 'master',
  '{"version":2,"material":"write","labor":"write","equipment":"write","subcontractor":"write","others":"write","capLeases":"write","consumable":"write","invoices":"write","projects":"write","users":"write","employees":"write"}'::jsonb, true
) on conflict (id) do nothing;

commit;
