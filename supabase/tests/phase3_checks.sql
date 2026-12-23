-- Phase 3 checks. Run after the billing migration and phase3_synthetic.sql.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/phase3_checks.sql
-- The script rolls back its own writes. A failed check raises.

begin;

create temp table phase3_results (
  check_name text primary key,
  status text not null,
  detail text
);
grant select, insert, update, delete on phase3_results to authenticated;

insert into phase3_results
select 'preserved_acme_cost_sum',
  case when coalesce(sum(cost), 0) = 4834.50 then 'PASS' else 'FAIL' end,
  coalesce(sum(cost)::text, 'none')
from public.project_costs
where project_id = '22222222-2222-4222-8222-2222222222a1';

insert into phase3_results
select 'preserved_beta_cost_sum',
  case when coalesce(sum(cost), 0) = 175 then 'PASS' else 'FAIL' end,
  coalesce(sum(cost)::text, 'none')
from public.project_costs
where project_id = '22222222-2222-4222-8222-2222222222b1';

insert into phase3_results
select 'preserved_acme_invoice_sum',
  case when coalesce(sum(amount), 0) = 2300 then 'PASS' else 'FAIL' end,
  coalesce(sum(amount)::text, 'none')
from public.customer_invoices
where project_id = '22222222-2222-4222-8222-2222222222a1';

insert into phase3_results
select 'preserved_beta_invoice_sum',
  case when coalesce(sum(amount), 0) = 400 then 'PASS' else 'FAIL' end,
  coalesce(sum(amount)::text, 'none')
from public.customer_invoices
where project_id = '22222222-2222-4222-8222-2222222222b1';

insert into phase3_results
select 'acme_comped',
  case when status = 'comped' then 'PASS' else 'FAIL' end,
  status
from public.tenant_billing
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

insert into phase3_results
select 'beta_comped',
  case when status = 'comped' then 'PASS' else 'FAIL' end,
  status
from public.tenant_billing
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

insert into phase3_results
select 'trial_co_trialing',
  case when status = 'trialing' and trial_ends_at > now() + interval '13 days' and trial_ends_at < now() + interval '15 days'
    then 'PASS' else 'FAIL' end,
  status || ' ' || coalesce(trial_ends_at::text, 'null')
from public.tenant_billing
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

insert into phase3_results
select 'plan_seat_constants',
  case when public.billing_plan_included_seats('starter') = 2
    and public.billing_plan_included_seats('team') = 5
    and public.billing_plan_included_seats('shop') = 10
    and public.billing_trial_paid_seat_cap() = 10
    then 'PASS' else 'FAIL' end,
  null;

-- Access state matrix
do $$
declare
  v jsonb;
begin
  update public.billing_settings set enforcement_mode = 'off';
  v := public.billing_access_state('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4');
  insert into phase3_results values (
    'access_off_full',
    case when v->>'access' = 'full' then 'PASS' else 'FAIL' end,
    v->>'access'
  );

  update public.billing_settings set enforcement_mode = 'on';

  v := public.billing_access_state('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  insert into phase3_results values (
    'access_comped_full',
    case when v->>'access' = 'full' and (v->>'comped')::boolean then 'PASS' else 'FAIL' end,
    v->>'access'
  );

  v := public.billing_access_state('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3');
  insert into phase3_results values (
    'access_trial_full',
    case when v->>'access' = 'full' then 'PASS' else 'FAIL' end,
    v->>'access'
  );

  v := public.billing_access_state('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4');
  insert into phase3_results values (
    'access_trial_expired_readonly',
    case when v->>'access' = 'read_only' and v->>'reason' = 'trial_expired' then 'PASS' else 'FAIL' end,
    coalesce(v->>'reason', v->>'access')
  );

  v := public.billing_access_state('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5');
  insert into phase3_results values (
    'access_active_full',
    case when v->>'access' = 'full' and (v->>'seat_limit')::int = 6 then 'PASS' else 'FAIL' end,
    v->>'seat_limit'
  );

  v := public.billing_access_state('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6');
  insert into phase3_results values (
    'access_past_due_grace',
    case when v->>'access' = 'grace' then 'PASS' else 'FAIL' end,
    v->>'access'
  );

  v := public.billing_access_state('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7');
  insert into phase3_results values (
    'access_canceled_readonly',
    case when v->>'access' = 'read_only' then 'PASS' else 'FAIL' end,
    v->>'access'
  );

  v := public.billing_access_state('00000000-0000-4000-8000-000000000099');
  insert into phase3_results values (
    'access_missing_row_full',
    case when v->>'access' = 'full' then 'PASS' else 'FAIL' end,
    v->>'access'
  );
end $$;

-- Seat counting
insert into phase3_results
select 'paid_used_excludes_viewers',
  case when public.billing_paid_seats_used('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5') = 5 then 'PASS' else 'FAIL' end,
  public.billing_paid_seats_used('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5')::text;

-- Reservation counting with invites
do $$
declare
  v_reserved int;
  v_message text;
  v_detail text;
  v_sqlstate text;
  v_invite uuid;
begin
  update public.billing_settings set enforcement_mode = 'on';

  -- Paid Team Co has 5 used / 6 limit. One pending paid invite should reserve the last seat.
  insert into public.user_invitations (
    id, tenant_id, email, role, permissions, invited_by, invite_type, status, expires_at
  ) values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
    'extra-pm@example.test',
    'entry',
    '{}'::jsonb,
    '11111111-1111-4111-8111-1111111111e1',
    'email',
    'pending',
    now() + interval '7 days'
  );
  v_reserved := public.billing_paid_seats_reserved('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5');
  insert into phase3_results values (
    'reserved_email_invite',
    case when v_reserved >= 1 then 'PASS' else 'FAIL' end,
    v_reserved::text
  );

  begin
    insert into public.user_invitations (
      tenant_id, email, role, permissions, invited_by, invite_type, status, expires_at
    ) values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      'overflow-pm@example.test',
      'entry',
      '{}'::jsonb,
      '11111111-1111-4111-8111-1111111111e1',
      'email',
      'pending',
      now() + interval '7 days'
    );
    insert into phase3_results values ('seat_limit_blocks_invite', 'FAIL', 'succeeded');
  exception when others then
    get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail, v_sqlstate = returned_sqlstate;
    insert into phase3_results values (
      'seat_limit_blocks_invite',
      case when v_sqlstate = 'PT402' and v_message ilike '%BILLING_SEAT_LIMIT%' and v_detail ilike '%needed%'
        then 'PASS' else 'FAIL' end,
      left(coalesce(v_sqlstate || ' ' || v_message || ' ' || coalesce(v_detail, ''), ''), 200)
    );
  end;

  begin
    insert into public.user_invitations (
      tenant_id, email, role, permissions, invited_by, invite_type, status, expires_at
    ) values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      'viewer-ok@example.test',
      'view',
      '{}'::jsonb,
      '11111111-1111-4111-8111-1111111111e1',
      'email',
      'pending',
      now() + interval '7 days'
    );
    insert into phase3_results values ('viewer_invite_allowed', 'PASS', null);
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values ('viewer_invite_allowed', 'FAIL', v_message);
  end;

  -- Link invite reserves remaining uses
  insert into public.user_invitations (
    id, tenant_id, email, role, permissions, invited_by, invite_type, status, max_uses, use_count, expires_at
  ) values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    null,
    'entry',
    '{}'::jsonb,
    '11111111-1111-4111-8111-1111111111c1',
    'link',
    'pending',
    3,
    0,
    now() + interval '7 days'
  );
  insert into phase3_results values (
    'link_reserves_max_uses',
    case when public.billing_paid_seats_reserved('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3') >= 3 then 'PASS' else 'FAIL' end,
    public.billing_paid_seats_reserved('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3')::text
  );

  -- Expired invite ignored
  insert into public.user_invitations (
    id, tenant_id, email, role, permissions, invited_by, invite_type, status, expires_at
  ) values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    'expired@example.test',
    'entry',
    '{}'::jsonb,
    '11111111-1111-4111-8111-1111111111c1',
    'email',
    'pending',
    now() - interval '1 day'
  );
  insert into phase3_results values (
    'expired_invite_not_reserved',
    case when public.billing_paid_seats_reserved('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3') = 3 then 'PASS' else 'FAIL' end,
    public.billing_paid_seats_reserved('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3')::text
  );

  -- Fill every paid seat (Team included 5, no extras) then promote a viewer.
  update public.user_invitations
  set status = 'revoked', revoked_at = now()
  where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  update public.tenant_billing
  set extra_seats = 0
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
  begin
    update public.users
    set role = 'entry'
    where id = '11111111-1111-4111-8111-1111111111e6';
    insert into phase3_results values ('promote_viewer_blocked', 'FAIL', 'succeeded');
  exception when others then
    get stacked diagnostics v_message = message_text, v_sqlstate = returned_sqlstate;
    insert into phase3_results values (
      'promote_viewer_blocked',
      case when v_sqlstate = 'PT402' and v_message ilike '%BILLING_SEAT_LIMIT%' then 'PASS' else 'FAIL' end,
      left(coalesce(v_sqlstate || ' ' || v_message, ''), 160)
    );
  end;
  update public.tenant_billing
  set extra_seats = 1
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';

  -- Demotion always succeeds
  begin
    update public.users
    set role = 'view'
    where id = '11111111-1111-4111-8111-1111111111e5';
    insert into phase3_results values ('demotion_allowed', 'PASS', null);
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values ('demotion_allowed', 'FAIL', v_message);
  end;

  -- Enforcement off never blocks
  update public.billing_settings set enforcement_mode = 'off';
  begin
    insert into public.user_invitations (
      tenant_id, email, role, permissions, invited_by, invite_type, status, expires_at
    ) values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      'off-mode@example.test',
      'entry',
      '{}'::jsonb,
      '11111111-1111-4111-8111-1111111111e1',
      'email',
      'pending',
      now() + interval '7 days'
    );
    insert into phase3_results values ('enforcement_off_allows', 'PASS', null);
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values ('enforcement_off_allows', 'FAIL', v_message);
  end;

  update public.billing_settings set enforcement_mode = 'on';
end $$;

-- Read-only enforcement on Expired Trial Co
do $$
declare
  v_message text;
  v_sqlstate text;
  v_project uuid := '22222222-2222-4222-8222-2222222222d1';
begin
  update public.billing_settings set enforcement_mode = 'on';

  insert into public.projects (
    id, tenant_id, "jobNumber", "jobName", customer, "fieldShopBoth", "totalContractValue", status
  ) values (
    v_project,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    'JOB-T-001', 'Trial Job', 'Trial Customer', 'Field', 1000, 'Active'
  ) on conflict (id) do nothing;

  -- Move project to expired tenant for write test via a disposable project
  begin
    insert into public.projects (
      id, tenant_id, "jobNumber", "jobName", customer, "fieldShopBoth", "totalContractValue", status
    ) values (
      '22222222-2222-4222-8222-2222222222d9',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      'JOB-X-001', 'Blocked', 'X', 'Field', 1, 'Active'
    );
    -- If insert somehow passes when seed triggers fire categories, still try a cost insert
    insert into phase3_results values ('readonly_project_insert', 'FAIL', 'succeeded');
  exception when others then
    get stacked diagnostics v_message = message_text, v_sqlstate = returned_sqlstate;
    insert into phase3_results values (
      'readonly_project_insert',
      case when v_sqlstate = 'PT402' and v_message ilike '%BILLING_READ_ONLY%' then 'PASS' else 'FAIL' end,
      left(coalesce(v_sqlstate || ' ' || v_message, ''), 160)
    );
  end;

  -- Own profile update still works for expired master
  begin
    update public.users
    set name = 'Expired Master Updated'
    where id = '11111111-1111-4111-8111-1111111111d1';
    insert into phase3_results values ('readonly_own_profile_ok', 'PASS', null);
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values ('readonly_own_profile_ok', 'FAIL', v_message);
  end;

  -- Trial Co can write
  begin
    update public.projects set "jobName" = 'Trial Job Updated' where id = v_project;
    insert into phase3_results values ('trial_can_write', 'PASS', null);
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values ('trial_can_write', 'FAIL', v_message);
  end;
end $$;

-- RLS
do $$
declare
  v_count int;
  v_message text;
begin
  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-1111111111e1","role":"authenticated"}',
    true
  );
  execute 'set local role authenticated';
  select count(*) into v_count from public.tenant_billing where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
  insert into phase3_results values (
    'rls_master_reads_own',
    case when v_count = 1 then 'PASS' else 'FAIL' end,
    v_count::text
  );
  select count(*) into v_count from public.tenant_billing where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  insert into phase3_results values (
    'rls_master_cannot_read_other',
    case when v_count = 0 then 'PASS' else 'FAIL' end,
    v_count::text
  );
  reset role;

  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-1111111111e2","role":"authenticated"}',
    true
  );
  execute 'set local role authenticated';
  select count(*) into v_count from public.tenant_billing;
  insert into phase3_results values (
    'rls_pm_cannot_read_billing',
    case when v_count = 0 then 'PASS' else 'FAIL' end,
    v_count::text
  );
  begin
    insert into public.billing_events (id, type) values ('evt_test_rls', 'test');
    insert into phase3_results values ('rls_auth_cannot_write_events', 'FAIL', 'succeeded');
  exception when others then
    insert into phase3_results values ('rls_auth_cannot_write_events', 'PASS', null);
  end;
  reset role;
end $$;

-- Last master still protected
do $$
declare
  v_message text;
begin
  begin
    update public.users
    set is_active = false
    where id = '11111111-1111-4111-8111-1111111111c1';
    insert into phase3_results values ('protect_last_master', 'FAIL', 'succeeded');
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values (
      'protect_last_master',
      case when v_message ilike '%master%' then 'PASS' else 'FAIL' end,
      left(v_message, 120)
    );
  end;
end $$;

-- Backfill idempotent
insert into public.tenant_billing (tenant_id, status, comped_reason)
select 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'trialing', 'should not overwrite'
on conflict (tenant_id) do nothing;

insert into phase3_results
select 'backfill_no_overwrite',
  case when status = 'comped' then 'PASS' else 'FAIL' end,
  status
from public.tenant_billing
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

-- Enforcement off: expired trial writes like pre-Phase-3
do $$
declare
  v_message text;
begin
  update public.billing_settings set enforcement_mode = 'off';
  begin
    insert into public.projects (
      id, tenant_id, "jobNumber", "jobName", customer, "fieldShopBoth", "totalContractValue", status
    ) values (
      '22222222-2222-4222-8222-2222222222e0',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      'JOB-OFF-001', 'Off Mode', 'X', 'Field', 1, 'Active'
    );
    insert into phase3_results values ('enforcement_off_expired_can_write', 'PASS', null);
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values ('enforcement_off_expired_can_write', 'FAIL', v_message);
  end;
end $$;

-- create_workspace still works and starts a trial
do $$
declare
  v_result jsonb;
  v_tenant uuid;
  v_status text;
  v_ends timestamptz;
  v_message text;
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111181',
    'authenticated', 'authenticated', 'new-workspace@example.test',
    'x', now(), '{"provider":"email","providers":["email"]}', '{"name":"New Owner"}',
    now(), now(), '', '', '', ''
  ) on conflict (id) do nothing;
  insert into public.users (id, tenant_id, name, email, role, permissions, is_active)
  values (
    '11111111-1111-4111-8111-111111111181',
    null,
    'New Owner',
    'new-workspace@example.test',
    'entry',
    '{}'::jsonb,
    true
  )
  on conflict (id) do update
    set tenant_id = null,
        name = excluded.name,
        email = excluded.email,
        role = 'entry',
        is_active = true;
  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-111111111181","role":"authenticated","email":"new-workspace@example.test"}',
    true
  );
  execute 'set local role authenticated';
  begin
    v_result := public.create_workspace('Phase3 Workspace', 'phase3-workspace', 'new-workspace@example.test', null, 'professional');
    v_tenant := coalesce((v_result->>'id')::uuid, (v_result->'tenant'->>'id')::uuid);
    execute 'reset role';
    select status, trial_ends_at into v_status, v_ends
    from public.tenant_billing
    where tenant_id = v_tenant;
    insert into phase3_results values (
      'create_workspace_starts_trial',
      case when v_status = 'trialing' and v_ends > now() + interval '13 days' then 'PASS' else 'FAIL' end,
      coalesce(v_status, 'missing') || ' ' || coalesce(v_tenant::text, 'no-tenant')
    );
  exception when others then
    get stacked diagnostics v_message = message_text;
    execute 'reset role';
    insert into phase3_results values ('create_workspace_starts_trial', 'FAIL', left(v_message, 160));
  end;
end $$;

-- Reactivation beyond the limit, accept after seats drop, cascade delete
do $$
declare
  v_message text;
  v_sqlstate text;
  v_status text;
  v_count int;
begin
  update public.billing_settings set enforcement_mode = 'on';
  -- Earlier checks leave a demotion and a leftover pending invite. Restore a full paid team.
  update public.users
  set role = 'entry', is_active = true
  where id = '11111111-1111-4111-8111-1111111111e5';
  update public.user_invitations
  set status = 'revoked', revoked_at = now()
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5'
    and status = 'pending';
  update public.tenant_billing set extra_seats = 0 where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111182',
    'authenticated', 'authenticated', 'inactive-pm@example.test',
    'x', now(), '{"provider":"email","providers":["email"]}', '{"name":"Inactive PM"}',
    now(), now(), '', '', '', ''
  ) on conflict (id) do nothing;
  insert into public.users (id, tenant_id, name, email, role, permissions, is_active)
  values (
    '11111111-1111-4111-8111-111111111182',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
    'Inactive PM',
    'inactive-pm@example.test',
    'entry',
    '{}'::jsonb,
    false
  )
  on conflict (id) do update
    set tenant_id = excluded.tenant_id,
        role = 'entry',
        is_active = false;

  begin
    update public.users set is_active = true where id = '11111111-1111-4111-8111-111111111182';
    insert into phase3_results values ('reactivate_beyond_limit', 'FAIL', 'succeeded');
  exception when others then
    get stacked diagnostics v_message = message_text, v_sqlstate = returned_sqlstate;
    insert into phase3_results values (
      'reactivate_beyond_limit',
      case when v_sqlstate = 'PT402' and v_message ilike '%BILLING_SEAT_LIMIT%' then 'PASS' else 'FAIL' end,
      left(coalesce(v_sqlstate || ' ' || v_message, ''), 160)
    );
  end;

  update public.tenant_billing set extra_seats = 1 where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
  insert into public.user_invitations (
    id, tenant_id, email, role, permissions, invited_by, invitation_token, invite_type, status, expires_at
  ) values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
    'late-accept@example.test',
    'entry',
    '{}'::jsonb,
    '11111111-1111-4111-8111-1111111111e1',
    'phase3-late-accept-token',
    'email',
    'pending',
    now() + interval '7 days'
  );
  update public.tenant_billing set extra_seats = 0 where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111183',
    'authenticated', 'authenticated', 'late-accept@example.test',
    'x', now(), '{"provider":"email","providers":["email"]}', '{"name":"Late Accept"}',
    now(), now(), '', '', '', ''
  ) on conflict (id) do nothing;
  insert into public.users (id, tenant_id, name, email, role, permissions, is_active)
  values (
    '11111111-1111-4111-8111-111111111183',
    null,
    'Late Accept',
    'late-accept@example.test',
    'entry',
    '{}'::jsonb,
    true
  )
  on conflict (id) do update
    set tenant_id = null,
        email = excluded.email,
        role = 'entry',
        is_active = true;
  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-111111111183","role":"authenticated","email":"late-accept@example.test"}',
    true
  );
  execute 'set local role authenticated';
  begin
    perform public.accept_tenant_invitation('phase3-late-accept-token');
    execute 'reset role';
    insert into phase3_results values ('accept_after_seat_reduction', 'FAIL', 'succeeded');
  exception when others then
    get stacked diagnostics v_message = message_text, v_sqlstate = returned_sqlstate;
    execute 'reset role';
    select status into v_status from public.user_invitations where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4';
    insert into phase3_results values (
      'accept_after_seat_reduction',
      case when v_sqlstate = 'PT402' and v_message ilike '%BILLING_SEAT_LIMIT%' and v_status = 'pending' then 'PASS' else 'FAIL' end,
      left(coalesce(v_sqlstate || ' ' || v_message || ' ' || coalesce(v_status, ''), ''), 180)
    );
  end;

  insert into public.tenants (id, subdomain, name, email, status, plan)
  values (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
    'cascade-co',
    'Cascade Co',
    'cascade@example.test',
    'active',
    'professional'
  );
  update public.tenant_billing
  set status = 'trialing',
      trial_ends_at = now() - interval '1 day'
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8';
  -- Builtin category deletes are blocked by a Phase 2 rule. Disable that
  -- trigger only long enough to prove billing does not block tenant cascade.
  alter table public.cost_categories disable trigger cost_categories_enforce;
  begin
    delete from public.tenants where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8';
    select count(*) into v_count from public.tenant_billing where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8';
    insert into phase3_results values (
      'cascade_delete_tenant',
      case when v_count = 0 then 'PASS' else 'FAIL' end,
      v_count::text
    );
  exception when others then
    get stacked diagnostics v_message = message_text;
    insert into phase3_results values ('cascade_delete_tenant', 'FAIL', left(v_message, 160));
  end;
  alter table public.cost_categories enable trigger cost_categories_enforce;

  update public.tenant_billing set extra_seats = 1 where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';

  -- Unlimited paid link must be able to fill the last trial seat (10/10)
  -- and the next accept must still be rejected.
  update public.billing_settings set enforcement_mode = 'on';
  insert into public.tenants (id, subdomain, name, email, status, plan)
  values (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
    'link-fill',
    'Link Fill Co',
    'link-fill@example.test',
    'active',
    'professional'
  );
  update public.tenant_billing
  set status = 'trialing',
      trial_started_at = now(),
      trial_ends_at = now() + interval '14 days',
      plan_key = null,
      extra_seats = 0
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9';

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
  )
  select
    '00000000-0000-0000-0000-000000000000',
    ('11111111-1111-4111-8111-1111111112' || lpad(n::text, 2, '0'))::uuid,
    'authenticated',
    'authenticated',
    'link-fill-' || n || '@example.test',
    'x',
    now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('name', 'Link Fill ' || n),
    now(), now(), '', '', '', ''
  from generate_series(1, 11) as n
  on conflict (id) do nothing;

  insert into public.users (id, tenant_id, name, email, role, permissions, is_active)
  select
    ('11111111-1111-4111-8111-1111111112' || lpad(n::text, 2, '0'))::uuid,
    case when n <= 9 then 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'::uuid else null end,
    'Link Fill ' || n,
    'link-fill-' || n || '@example.test',
    case when n = 1 then 'master' else 'entry' end,
    '{}'::jsonb,
    true
  from generate_series(1, 11) as n
  on conflict (id) do update
    set tenant_id = excluded.tenant_id,
        role = excluded.role,
        is_active = true;

  insert into public.user_invitations (
    id, tenant_id, email, role, permissions, invited_by, invitation_token,
    invite_type, status, max_uses, use_count, expires_at
  ) values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
    null,
    'entry',
    '{}'::jsonb,
    '11111111-1111-4111-8111-111111111201',
    'phase3-unlimited-link',
    'link',
    'pending',
    null,
    0,
    now() + interval '7 days'
  );

  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-111111111210","role":"authenticated","email":"link-fill-10@example.test"}',
    true
  );
  execute 'set local role authenticated';
  begin
    perform public.accept_tenant_invitation('phase3-unlimited-link');
    execute 'reset role';
    insert into phase3_results values (
      'unlimited_link_fills_last_trial_seat',
      case
        when public.billing_paid_seats_used('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9') = 10
         and (select use_count from public.user_invitations where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9') = 1
         and (select status from public.user_invitations where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9') = 'pending'
        then 'PASS' else 'FAIL'
      end,
      public.billing_paid_seats_used('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9')::text
    );
  exception when others then
    get stacked diagnostics v_message = message_text, v_sqlstate = returned_sqlstate;
    execute 'reset role';
    insert into phase3_results values (
      'unlimited_link_fills_last_trial_seat',
      'FAIL',
      left(coalesce(v_sqlstate || ' ' || v_message, ''), 180)
    );
  end;

  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-111111111211","role":"authenticated","email":"link-fill-11@example.test"}',
    true
  );
  execute 'set local role authenticated';
  begin
    perform public.accept_tenant_invitation('phase3-unlimited-link');
    execute 'reset role';
    insert into phase3_results values ('unlimited_link_rejects_seat_11', 'FAIL', 'succeeded');
  exception when others then
    get stacked diagnostics v_message = message_text, v_sqlstate = returned_sqlstate;
    execute 'reset role';
    insert into phase3_results values (
      'unlimited_link_rejects_seat_11',
      case when v_sqlstate = 'PT402' and v_message ilike '%BILLING_SEAT_LIMIT%' then 'PASS' else 'FAIL' end,
      left(coalesce(v_sqlstate || ' ' || v_message, ''), 180)
    );
  end;

  insert into phase3_results
  select 'storage_policies_require_writable',
    case when count(*) = 3 then 'PASS' else 'FAIL' end,
    count(*)::text
  from pg_policies
  where schemaname = 'storage'
    and tablename = 'objects'
    and policyname in ('attachments_storage_insert', 'attachments_storage_update', 'attachments_storage_delete')
    and (coalesce(qual, '') || coalesce(with_check, '')) like '%billing_tenant_can_write%';

  insert into storage.objects (bucket_id, name)
  values (
    'attachments',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4/projects/readonly/note.txt'
  );
  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-1111111111d1","role":"authenticated","email":"master-expired@example.test"}',
    true
  );
  execute 'set local role authenticated';
  begin
    delete from storage.objects
    where bucket_id = 'attachments'
      and name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4/projects/readonly/note.txt';
    execute 'reset role';
    insert into phase3_results values (
      'readonly_storage_delete_blocked',
      case when exists (
        select 1 from storage.objects
        where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4/projects/readonly/note.txt'
      ) then 'PASS' else 'FAIL' end,
      null
    );
  exception when others then
    execute 'reset role';
    insert into phase3_results values (
      'readonly_storage_delete_blocked',
      case when exists (
        select 1 from storage.objects
        where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4/projects/readonly/note.txt'
      ) then 'PASS' else 'FAIL' end,
      left(sqlerrm, 120)
    );
  end;

  update public.billing_settings set enforcement_mode = 'off';
end $$;

do $$
declare
  v_row record;
begin
  for v_row in select * from phase3_results where status <> 'PASS' order by check_name loop
    raise exception 'phase3 check failed: % (%)', v_row.check_name, v_row.detail;
  end loop;
  raise notice 'phase3 checks passed (%)', (select count(*) from phase3_results);
end $$;

rollback;
