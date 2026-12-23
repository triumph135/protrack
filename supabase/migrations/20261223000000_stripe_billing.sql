-- Phase 3: Stripe billing, self-serve trials, and seat expansion.
--
-- Purpose
--   billing_settings, tenant_billing, billing_events. New tenants start a
--   14-day trial. Existing tenants are backfilled as comped. Enforcement
--   defaults to off. Seat and read-only locks are database triggers.
--
-- Assumes
--   Migrations through 20261121000000 are applied. Safe to run twice.
--   One transaction. Existing tables and functions are not redefined.
--   Storage write policies gain a read-only check and rollback restores them.
--   New tables start empty except the backfill and the settings row.
--   Cost and invoice amounts are not updated.
--
-- Verify
--   supabase/tests/phase3_checks.sql. Sums of existing project_costs.cost
--   and customer_invoices.amount are unchanged.

begin;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.billing_settings (
  id boolean primary key default true check (id),
  enforcement_mode text not null default 'off' check (enforcement_mode in ('off', 'on')),
  updated_at timestamptz not null default now()
);

insert into public.billing_settings (id, enforcement_mode)
values (true, 'off')
on conflict (id) do nothing;

create table if not exists public.tenant_billing (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  status text not null check (status in (
    'trialing', 'active', 'past_due', 'canceled', 'unpaid',
    'incomplete', 'incomplete_expired', 'paused', 'comped'
  )),
  plan_key text null check (plan_key in ('starter', 'team', 'shop')),
  extra_seats integer not null default 0 check (extra_seats >= 0),
  trial_started_at timestamptz null,
  trial_ends_at timestamptz null,
  stripe_customer_id text null unique,
  stripe_subscription_id text null unique,
  stripe_price_id text null,
  current_period_end timestamptz null,
  cancel_at_period_end boolean not null default false,
  past_due_since timestamptz null,
  ended_at timestamptz null,
  last_stripe_event_created timestamptz null,
  pending_extra_seats integer null check (pending_extra_seats is null or pending_extra_seats >= 0),
  pending_plan_key text null check (pending_plan_key is null or pending_plan_key in ('starter', 'team', 'shop')),
  comped_reason text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_events (
  id text primary key,
  type text not null,
  stripe_created timestamptz null,
  tenant_id uuid null references public.tenants(id) on delete set null,
  status text not null default 'received' check (status in ('received', 'processed', 'ignored', 'failed')),
  error text null,
  payload jsonb null,
  received_at timestamptz not null default now(),
  processed_at timestamptz null
);

create index if not exists billing_events_tenant_received_idx
  on public.billing_events (tenant_id, received_at desc);

drop trigger if exists tenant_billing_updated_at on public.tenant_billing;
create trigger tenant_billing_updated_at
  before update on public.tenant_billing
  for each row execute function public.update_updated_at_column();

drop trigger if exists billing_settings_updated_at on public.billing_settings;
create trigger billing_settings_updated_at
  before update on public.billing_settings
  for each row execute function public.update_updated_at_column();

-- Backfill existing tenants as complimentary.
insert into public.tenant_billing (tenant_id, status, comped_reason)
select t.id, 'comped', 'Existing company before Phase 3'
from public.tenants t
where not exists (
  select 1 from public.tenant_billing b where b.tenant_id = t.id
);

-- ---------------------------------------------------------------------------
-- Helper functions (new only)
-- ---------------------------------------------------------------------------

create or replace function public.billing_plan_included_seats(p_plan text)
returns integer
language sql
immutable
as $$
  select case p_plan
    when 'starter' then 2
    when 'team' then 5
    when 'shop' then 10
    else 0
  end;
$$;

create or replace function public.billing_trial_paid_seat_cap()
returns integer
language sql
immutable
as $$
  select 10;
$$;

create or replace function public.billing_enforcement_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select enforcement_mode = 'on' from public.billing_settings where id = true),
    false
  );
$$;

create or replace function public.billing_paid_seats_used(p_tenant uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.users u
  where u.tenant_id = p_tenant
    and coalesce(u.is_active, false) = true
    and coalesce(u.role, '') <> 'view';
$$;

create or replace function public.billing_paid_seats_reserved(p_tenant uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(
    case
      when i.invite_type = 'link' and i.max_uses is null then 1
      when i.invite_type = 'link' then greatest(coalesce(i.max_uses, 0) - coalesce(i.use_count, 0), 0)
      else 1
    end
  ), 0)::integer
  from public.user_invitations i
  where i.tenant_id = p_tenant
    and i.status = 'pending'
    and i.revoked_at is null
    and i.expires_at > now()
    and coalesce(i.role, '') <> 'view';
$$;

create or replace function public.billing_viewers_count(p_tenant uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.users u
  where u.tenant_id = p_tenant
    and coalesce(u.is_active, false) = true
    and coalesce(u.role, '') = 'view';
$$;

create or replace function public.billing_seat_limit(p_tenant uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.tenant_billing%rowtype;
begin
  select * into v_row from public.tenant_billing where tenant_id = p_tenant;
  if not found then
    return null;
  end if;

  if not public.billing_enforcement_on() then
    return null;
  end if;

  if v_row.status = 'comped' then
    return null;
  end if;

  if v_row.status = 'trialing' and v_row.trial_ends_at is not null and now() < v_row.trial_ends_at then
    return public.billing_trial_paid_seat_cap();
  end if;

  if v_row.status = 'active'
     or (v_row.status = 'past_due' and v_row.past_due_since is not null and now() < v_row.past_due_since + interval '7 days')
     or (v_row.status = 'canceled' and v_row.cancel_at_period_end and v_row.current_period_end is not null and now() < v_row.current_period_end)
  then
    return public.billing_plan_included_seats(v_row.plan_key) + coalesce(v_row.extra_seats, 0);
  end if;

  return 0;
end;
$$;

create or replace function public.billing_access_state(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.tenant_billing%rowtype;
  v_enforcement text := 'off';
  v_access text := 'full';
  v_reason text := null;
  v_trial_days integer := null;
  v_used integer;
  v_reserved integer;
  v_viewers integer;
  v_limit integer;
  v_included integer := 0;
begin
  select coalesce(
    (select enforcement_mode from public.billing_settings where id = true),
    'off'
  ) into v_enforcement;

  select * into v_row from public.tenant_billing where tenant_id = p_tenant;
  if not found then
    return jsonb_build_object(
      'status', null,
      'plan_key', null,
      'access', 'full',
      'reason', null,
      'trial_ends_at', null,
      'trial_days_left', null,
      'current_period_end', null,
      'cancel_at_period_end', false,
      'past_due_since', null,
      'paid_seats_used', 0,
      'paid_seats_reserved', 0,
      'viewers', 0,
      'seat_limit', null,
      'extra_seats', 0,
      'included_seats', 0,
      'enforcement_mode', v_enforcement,
      'comped', false,
      'pending_extra_seats', null,
      'pending_plan_key', null
    );
  end if;

  v_used := public.billing_paid_seats_used(p_tenant);
  v_reserved := public.billing_paid_seats_reserved(p_tenant);
  v_viewers := public.billing_viewers_count(p_tenant);
  v_included := public.billing_plan_included_seats(v_row.plan_key);

  if v_row.trial_ends_at is not null then
    v_trial_days := greatest(0, ceil(extract(epoch from (v_row.trial_ends_at - now())) / 86400.0)::integer);
  end if;

  if v_enforcement = 'off' then
    v_access := 'full';
    v_reason := null;
  elsif v_row.status = 'comped' then
    v_access := 'full';
    v_reason := null;
  elsif v_row.status = 'trialing' then
    if v_row.trial_ends_at is not null and now() < v_row.trial_ends_at then
      v_access := 'full';
      v_reason := null;
    else
      v_access := 'read_only';
      v_reason := 'trial_expired';
    end if;
  elsif v_row.status = 'active' then
    v_access := 'full';
    v_reason := null;
  elsif v_row.status = 'past_due' then
    if v_row.past_due_since is not null and now() < v_row.past_due_since + interval '7 days' then
      v_access := 'grace';
      v_reason := 'past_due';
    else
      v_access := 'read_only';
      v_reason := 'past_due';
    end if;
  elsif v_row.status = 'canceled' then
    if v_row.cancel_at_period_end and v_row.current_period_end is not null and now() < v_row.current_period_end then
      v_access := 'full';
      v_reason := null;
    else
      v_access := 'read_only';
      v_reason := 'canceled';
    end if;
  elsif v_row.status in ('unpaid', 'incomplete', 'incomplete_expired', 'paused') then
    v_access := 'read_only';
    v_reason := v_row.status;
  else
    v_access := 'full';
    v_reason := null;
  end if;

  v_limit := public.billing_seat_limit(p_tenant);

  return jsonb_build_object(
    'status', v_row.status,
    'plan_key', v_row.plan_key,
    'access', v_access,
    'reason', v_reason,
    'trial_ends_at', v_row.trial_ends_at,
    'trial_days_left', v_trial_days,
    'current_period_end', v_row.current_period_end,
    'cancel_at_period_end', v_row.cancel_at_period_end,
    'past_due_since', v_row.past_due_since,
    'paid_seats_used', v_used,
    'paid_seats_reserved', v_reserved,
    'viewers', v_viewers,
    'seat_limit', v_limit,
    'extra_seats', coalesce(v_row.extra_seats, 0),
    'included_seats', v_included,
    'enforcement_mode', v_enforcement,
    'comped', v_row.status = 'comped',
    'pending_extra_seats', v_row.pending_extra_seats,
    'pending_plan_key', v_row.pending_plan_key
  );
end;
$$;

create or replace function public.billing_tenant_can_write(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((public.billing_access_state(p_tenant) ->> 'access') <> 'read_only', true);
$$;

create or replace function public.billing_my_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_state jsonb;
  v_is_manager boolean := false;
begin
  if v_tenant is null then
    return jsonb_build_object(
      'status', null,
      'access', 'full',
      'is_billing_manager', false,
      'enforcement_mode', coalesce((select enforcement_mode from public.billing_settings where id = true), 'off')
    );
  end if;

  v_state := public.billing_access_state(v_tenant);
  v_is_manager := exists (
    select 1 from public.users u
    where u.id = public.current_profile_id()
      and u.tenant_id = v_tenant
      and coalesce(u.is_active, false) = true
      and u.role = 'master'
  );
  return v_state || jsonb_build_object('is_billing_manager', v_is_manager);
end;
$$;

-- ---------------------------------------------------------------------------
-- New-tenant trial trigger
-- ---------------------------------------------------------------------------

create or replace function public.tenants_billing_trial_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.tenant_billing (
    tenant_id, status, trial_started_at, trial_ends_at
  ) values (
    new.id, 'trialing', now(), now() + interval '14 days'
  )
  on conflict (tenant_id) do nothing;
  return new;
end;
$$;

drop trigger if exists tenants_billing_trial on public.tenants;
create trigger tenants_billing_trial
  after insert on public.tenants
  for each row execute function public.tenants_billing_trial_fn();

-- ---------------------------------------------------------------------------
-- Read-only enforcement
-- ---------------------------------------------------------------------------

create or replace function public.billing_enforce_writable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid;
  v_state jsonb;
  v_reason text;
  v_message text;
begin
  if tg_table_name = 'change_order_budgets' then
    if tg_op = 'DELETE' then
      select co.tenant_id into v_tenant
      from public.change_orders co
      where co.id = old.change_order_id;
    else
      select co.tenant_id into v_tenant
      from public.change_orders co
      where co.id = new.change_order_id;
    end if;
  else
    if tg_op = 'DELETE' then
      v_tenant := old.tenant_id;
    else
      v_tenant := new.tenant_id;
    end if;
  end if;

  if v_tenant is null then
    return coalesce(new, old);
  end if;

  if not exists (select 1 from public.tenants t where t.id = v_tenant) then
    return coalesce(new, old);
  end if;

  v_state := public.billing_access_state(v_tenant);
  if (v_state ->> 'access') = 'read_only' then
    v_reason := v_state ->> 'reason';
    v_message := case v_reason
      when 'trial_expired' then 'BILLING_READ_ONLY: Your free trial has ended. Choose a plan in Settings → Billing to make changes.'
      when 'past_due' then 'BILLING_READ_ONLY: Payment is past due. Update your card in Settings → Billing to make changes.'
      when 'canceled' then 'BILLING_READ_ONLY: Your subscription has ended. Choose a plan in Settings → Billing to make changes.'
      else 'BILLING_READ_ONLY: Your company is read-only. Choose a plan in Settings → Billing to make changes.'
    end;
    raise exception using errcode = 'PT402', message = v_message;
  end if;

  return coalesce(new, old);
end;
$$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'projects',
    'project_costs',
    'customer_invoices',
    'change_orders',
    'change_order_budgets',
    'project_budgets',
    'project_category_budgets',
    'employees',
    'employee_project_rates',
    'attachments',
    'cost_categories',
    'labor_field_definitions',
    'project_assignments',
    'report_definitions',
    'report_schedules',
    'report_schedule_recipients'
  ]
  loop
    execute format('drop trigger if exists %I on public.%I', v_table || '_billing_writable', v_table);
    execute format(
      'create trigger %I before insert or update or delete on public.%I for each row execute function public.billing_enforce_writable()',
      v_table || '_billing_writable',
      v_table
    );
  end loop;
end $$;

create or replace function public.billing_enforce_tenant_writable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state jsonb;
  v_reason text;
  v_message text;
begin
  if not exists (select 1 from public.tenants t where t.id = new.id) then
    return new;
  end if;

  v_state := public.billing_access_state(new.id);
  if (v_state ->> 'access') = 'read_only' then
    v_reason := v_state ->> 'reason';
    v_message := case v_reason
      when 'trial_expired' then 'BILLING_READ_ONLY: Your free trial has ended. Choose a plan in Settings → Billing to make changes.'
      when 'past_due' then 'BILLING_READ_ONLY: Payment is past due. Update your card in Settings → Billing to make changes.'
      when 'canceled' then 'BILLING_READ_ONLY: Your subscription has ended. Choose a plan in Settings → Billing to make changes.'
      else 'BILLING_READ_ONLY: Your company is read-only. Choose a plan in Settings → Billing to make changes.'
    end;
    raise exception using errcode = 'PT402', message = v_message;
  end if;
  return new;
end;
$$;

drop trigger if exists tenants_billing_writable on public.tenants;
create trigger tenants_billing_writable
  before update on public.tenants
  for each row execute function public.billing_enforce_tenant_writable();

-- ---------------------------------------------------------------------------
-- Seat enforcement
-- ---------------------------------------------------------------------------

create or replace function public.billing_raise_seat_limit(
  p_limit integer,
  p_used integer,
  p_reserved integer,
  p_needed integer
)
returns void
language plpgsql
as $$
declare
  v_detail text;
begin
  v_detail := json_build_object(
    'code', 'BILLING_SEAT_LIMIT',
    'limit', p_limit,
    'used', p_used,
    'reserved', p_reserved,
    'needed', coalesce(p_needed, 1)
  )::text;
  raise exception using
    errcode = 'PT402',
    message = format(
      'BILLING_SEAT_LIMIT: All %s paid seats are in use. A Master can add seats or upgrade the plan in Settings → Billing.',
      p_limit
    ),
    detail = v_detail;
end;
$$;

create or replace function public.billing_is_paid_role(p_role text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_role, '') <> 'view';
$$;

create or replace function public.billing_invite_reserves(p_role text, p_invite_type text, p_max_uses integer, p_use_count integer)
returns integer
language sql
immutable
as $$
  select case
    when not public.billing_is_paid_role(p_role) then 0
    when p_invite_type = 'link' and p_max_uses is null then 1
    when p_invite_type = 'link' then greatest(coalesce(p_max_uses, 0) - coalesce(p_use_count, 0), 0)
    else 1
  end;
$$;

create or replace function public.billing_enforce_seats_users()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid;
  v_becomes_paid boolean := false;
  v_was_paid boolean := false;
  v_state jsonb;
  v_limit integer;
  v_used integer;
  v_reserved integer;
begin
  if tg_op = 'INSERT' then
    v_tenant := new.tenant_id;
    v_becomes_paid := v_tenant is not null
      and coalesce(new.is_active, false) = true
      and public.billing_is_paid_role(new.role);
  elsif tg_op = 'UPDATE' then
    v_tenant := coalesce(new.tenant_id, old.tenant_id);
    v_was_paid := old.tenant_id is not null
      and coalesce(old.is_active, false) = true
      and public.billing_is_paid_role(old.role)
      and old.tenant_id = new.tenant_id;
    v_becomes_paid := new.tenant_id is not null
      and coalesce(new.is_active, false) = true
      and public.billing_is_paid_role(new.role)
      and not v_was_paid;
  end if;

  if not v_becomes_paid or v_tenant is null then
    return new;
  end if;

  -- Own profile-safe fields never create a paid seat by themselves.
  if tg_op = 'UPDATE'
     and new.tenant_id is not distinct from old.tenant_id
     and new.role is not distinct from old.role
     and new.is_active is not distinct from old.is_active
  then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('billing_seats:' || v_tenant::text, 0));

  v_state := public.billing_access_state(v_tenant);
  if (v_state ->> 'enforcement_mode') <> 'on' or (v_state ->> 'comped')::boolean then
    return new;
  end if;

  if (v_state ->> 'access') = 'read_only' then
    raise exception using
      errcode = 'PT402',
      message = 'BILLING_READ_ONLY: Your company is read-only. Choose a plan in Settings → Billing to make changes.';
  end if;

  v_limit := nullif(v_state ->> 'seat_limit', '')::integer;
  if v_limit is null then
    return new;
  end if;

  v_used := public.billing_paid_seats_used(v_tenant);
  if v_was_paid then
    v_used := greatest(v_used - 1, 0);
  end if;
  v_reserved := public.billing_paid_seats_reserved(v_tenant);

  if v_used >= v_limit then
    perform public.billing_raise_seat_limit(v_limit, v_used, v_reserved, 1);
  end if;

  return new;
end;
$$;

drop trigger if exists users_billing_enforce_seats on public.users;
create trigger users_billing_enforce_seats
  before insert or update of role, is_active, tenant_id on public.users
  for each row execute function public.billing_enforce_seats_users();

create or replace function public.billing_enforce_seats_invitations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid;
  v_state jsonb;
  v_limit integer;
  v_used integer;
  v_reserved integer;
  v_this integer := 0;
  v_usable boolean := false;
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  v_tenant := new.tenant_id;
  if v_tenant is null then
    return new;
  end if;

  v_usable := new.status = 'pending'
    and new.revoked_at is null
    and new.expires_at > now();

  if not v_usable then
    return new;
  end if;

  v_this := public.billing_invite_reserves(new.role, new.invite_type, new.max_uses, new.use_count);

  -- Viewer invites are only blocked when read-only.
  perform pg_advisory_xact_lock(hashtextextended('billing_seats:' || v_tenant::text, 0));

  v_state := public.billing_access_state(v_tenant);
  if (v_state ->> 'enforcement_mode') <> 'on' or (v_state ->> 'comped')::boolean then
    return new;
  end if;

  if (v_state ->> 'access') = 'read_only' then
    raise exception using
      errcode = 'PT402',
      message = 'BILLING_READ_ONLY: Your company is read-only. Choose a plan in Settings → Billing to make changes.';
  end if;

  if v_this <= 0 then
    return new;
  end if;

  -- Accepting a link increments use_count after the users trigger has already
  -- enforced the seat limit. An unlimited link still reserves 1 seat, so
  -- re-checking capacity here would reject the accept that just filled the last seat.
  if tg_op = 'UPDATE'
     and old.status = 'pending'
     and new.status = 'pending'
     and old.revoked_at is null
     and new.revoked_at is null
     and new.role is not distinct from old.role
     and new.invite_type is not distinct from old.invite_type
     and new.max_uses is not distinct from old.max_uses
     and new.expires_at is not distinct from old.expires_at
     and new.use_count = coalesce(old.use_count, 0) + 1
  then
    return new;
  end if;

  v_limit := nullif(v_state ->> 'seat_limit', '')::integer;
  if v_limit is null then
    return new;
  end if;

  v_used := public.billing_paid_seats_used(v_tenant);
  v_reserved := public.billing_paid_seats_reserved(v_tenant);

  -- Exclude this invite from the reserved count when updating an existing row.
  if tg_op = 'UPDATE' then
    v_reserved := greatest(
      v_reserved - public.billing_invite_reserves(old.role, old.invite_type, old.max_uses, old.use_count),
      0
    );
  end if;

  if v_used + v_reserved + v_this > v_limit then
    perform public.billing_raise_seat_limit(v_limit, v_used, v_reserved, v_this);
  end if;

  return new;
end;
$$;

drop trigger if exists user_invitations_billing_enforce_seats on public.user_invitations;
create trigger user_invitations_billing_enforce_seats
  before insert or update of role, status, max_uses, revoked_at, expires_at, use_count on public.user_invitations
  for each row execute function public.billing_enforce_seats_invitations();

-- ---------------------------------------------------------------------------
-- RLS and grants
-- ---------------------------------------------------------------------------

alter table public.billing_settings enable row level security;
alter table public.tenant_billing enable row level security;
alter table public.billing_events enable row level security;

drop policy if exists tenant_billing_select on public.tenant_billing;
create policy tenant_billing_select on public.tenant_billing
  for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_master());

revoke all on table public.billing_settings from public, anon, authenticated;
revoke all on table public.tenant_billing from public, anon, authenticated;
revoke all on table public.billing_events from public, anon, authenticated;

grant select on table public.tenant_billing to authenticated;
grant select, insert, update, delete on table public.tenant_billing to service_role;
grant select, update on table public.billing_settings to service_role;
grant select, insert, update, delete on table public.billing_events to service_role;

revoke all on function public.billing_plan_included_seats(text) from public, anon;
revoke all on function public.billing_trial_paid_seat_cap() from public, anon;
revoke all on function public.billing_enforcement_on() from public, anon, authenticated;
revoke all on function public.billing_paid_seats_used(uuid) from public, anon, authenticated;
revoke all on function public.billing_paid_seats_reserved(uuid) from public, anon, authenticated;
revoke all on function public.billing_viewers_count(uuid) from public, anon, authenticated;
revoke all on function public.billing_seat_limit(uuid) from public, anon, authenticated;
revoke all on function public.billing_access_state(uuid) from public, anon, authenticated;
revoke all on function public.billing_tenant_can_write(uuid) from public, anon;
revoke all on function public.billing_my_state() from public, anon;
revoke all on function public.tenants_billing_trial_fn() from public, anon, authenticated;
revoke all on function public.billing_enforce_writable() from public, anon, authenticated;
revoke all on function public.billing_enforce_tenant_writable() from public, anon, authenticated;
revoke all on function public.billing_raise_seat_limit(integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.billing_is_paid_role(text) from public, anon;
revoke all on function public.billing_invite_reserves(text, text, integer, integer) from public, anon;
revoke all on function public.billing_enforce_seats_users() from public, anon, authenticated;
revoke all on function public.billing_enforce_seats_invitations() from public, anon, authenticated;

grant execute on function public.billing_plan_included_seats(text) to service_role;
grant execute on function public.billing_trial_paid_seat_cap() to service_role;
grant execute on function public.billing_enforcement_on() to service_role;
grant execute on function public.billing_paid_seats_used(uuid) to service_role;
grant execute on function public.billing_paid_seats_reserved(uuid) to service_role;
grant execute on function public.billing_viewers_count(uuid) to service_role;
grant execute on function public.billing_seat_limit(uuid) to service_role;
grant execute on function public.billing_access_state(uuid) to service_role;
grant execute on function public.billing_tenant_can_write(uuid) to authenticated, service_role;

-- Read-only companies can still view attachment files. Writes, replacements,
-- and deletes are blocked. Rollback restores the Phase 2 storage policies.
drop policy if exists attachments_storage_insert on storage.objects;
drop policy if exists attachments_storage_update on storage.objects;
drop policy if exists attachments_storage_delete on storage.objects;

create policy attachments_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and public.billing_tenant_can_write((select public.current_tenant_id()))
  );

create policy attachments_storage_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and public.billing_tenant_can_write((select public.current_tenant_id()))
  )
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and public.billing_tenant_can_write((select public.current_tenant_id()))
  );

create policy attachments_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and public.billing_tenant_can_write((select public.current_tenant_id()))
  );
grant execute on function public.billing_my_state() to authenticated, service_role;

commit;
