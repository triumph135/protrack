-- Rollback Phase 3 Stripe billing. Drops only the new objects.

begin;

-- Restore the storage policies from 20261117235751_storage_rls.sql before
-- dropping billing_tenant_can_write, which those Phase 3 policies call.
drop policy if exists attachments_storage_insert on storage.objects;
drop policy if exists attachments_storage_update on storage.objects;
drop policy if exists attachments_storage_delete on storage.objects;

create policy attachments_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
  );

create policy attachments_storage_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
  )
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
  );

create policy attachments_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
  );

drop trigger if exists user_invitations_billing_enforce_seats on public.user_invitations;
drop trigger if exists users_billing_enforce_seats on public.users;
drop trigger if exists tenants_billing_writable on public.tenants;
drop trigger if exists tenants_billing_trial on public.tenants;
drop trigger if exists tenant_billing_updated_at on public.tenant_billing;
drop trigger if exists billing_settings_updated_at on public.billing_settings;

drop trigger if exists projects_billing_writable on public.projects;
drop trigger if exists project_costs_billing_writable on public.project_costs;
drop trigger if exists customer_invoices_billing_writable on public.customer_invoices;
drop trigger if exists change_orders_billing_writable on public.change_orders;
drop trigger if exists change_order_budgets_billing_writable on public.change_order_budgets;
drop trigger if exists project_budgets_billing_writable on public.project_budgets;
drop trigger if exists project_category_budgets_billing_writable on public.project_category_budgets;
drop trigger if exists employees_billing_writable on public.employees;
drop trigger if exists employee_project_rates_billing_writable on public.employee_project_rates;
drop trigger if exists attachments_billing_writable on public.attachments;
drop trigger if exists cost_categories_billing_writable on public.cost_categories;
drop trigger if exists labor_field_definitions_billing_writable on public.labor_field_definitions;
drop trigger if exists project_assignments_billing_writable on public.project_assignments;
drop trigger if exists report_definitions_billing_writable on public.report_definitions;
drop trigger if exists report_schedules_billing_writable on public.report_schedules;
drop trigger if exists report_schedule_recipients_billing_writable on public.report_schedule_recipients;

drop function if exists public.billing_enforce_seats_invitations();
drop function if exists public.billing_enforce_seats_users();
drop function if exists public.billing_invite_reserves(text, text, integer, integer);
drop function if exists public.billing_is_paid_role(text);
drop function if exists public.billing_raise_seat_limit(integer, integer, integer, integer);
drop function if exists public.billing_enforce_tenant_writable();
drop function if exists public.billing_enforce_writable();
drop function if exists public.tenants_billing_trial_fn();
drop function if exists public.billing_my_state();
drop function if exists public.billing_tenant_can_write(uuid);
drop function if exists public.billing_access_state(uuid);
drop function if exists public.billing_seat_limit(uuid);
drop function if exists public.billing_viewers_count(uuid);
drop function if exists public.billing_paid_seats_reserved(uuid);
drop function if exists public.billing_paid_seats_used(uuid);
drop function if exists public.billing_enforcement_on();
drop function if exists public.billing_trial_paid_seat_cap();
drop function if exists public.billing_plan_included_seats(text);

drop table if exists public.billing_events;
drop table if exists public.tenant_billing;
drop table if exists public.billing_settings;

commit;
