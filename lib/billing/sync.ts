import { createAdminClient } from '@/lib/supabase-admin'
import { syncFromSubscription, type SyncedSubscription } from './webhook'
import type Stripe from 'stripe'

export async function applySubscriptionToTenant(params: {
  tenantId: string
  subscription: Stripe.Subscription
  customerId?: string | null
  eventCreated?: number | null
  allowUnknownPrice?: boolean
}): Promise<{ sync: SyncedSubscription; error?: string }> {
  const sync = syncFromSubscription(params.subscription)
  if (sync.unknownPrice && !sync.planKey && !params.allowUnknownPrice) {
    return { sync, error: 'Unknown Stripe price id on subscription' }
  }

  const admin = createAdminClient()
  const { data: existing } = await admin
    .from('tenant_billing')
    .select('status, past_due_since, plan_key, extra_seats, pending_extra_seats, pending_plan_key, last_stripe_event_created')
    .eq('tenant_id', params.tenantId)
    .maybeSingle()

  const enteringPastDue = sync.status === 'past_due' && existing?.status !== 'past_due'
  const leavingPastDue = sync.status === 'active' && existing?.status === 'past_due'

  const patch: Record<string, unknown> = {
    status: sync.status,
    plan_key: sync.planKey ?? existing?.plan_key ?? null,
    extra_seats: sync.extraSeats,
    pending_extra_seats:
      existing?.pending_extra_seats != null && sync.extraSeats === existing.pending_extra_seats
        ? null
        : existing?.pending_extra_seats ?? undefined,
    pending_plan_key:
      existing?.pending_plan_key && sync.planKey === existing.pending_plan_key
        ? null
        : existing?.pending_plan_key ?? undefined,
    stripe_subscription_id: params.subscription.id,
    stripe_price_id: sync.stripePriceId,
    current_period_end: sync.currentPeriodEnd,
    cancel_at_period_end: sync.cancelAtPeriodEnd,
    ended_at: sync.status === 'canceled' ? new Date().toISOString() : null,
  }

  if (params.customerId) {
    patch.stripe_customer_id = params.customerId
  }

  if (enteringPastDue) {
    patch.past_due_since = existing?.past_due_since || new Date().toISOString()
  } else if (leavingPastDue || sync.status === 'active') {
    if (leavingPastDue || sync.status === 'active') {
      patch.past_due_since = null
    }
  }

  if (typeof params.eventCreated === 'number') {
    patch.last_stripe_event_created = new Date(params.eventCreated * 1000).toISOString()
  }

  // Subscribing ends the app trial.
  if (sync.status === 'active' || sync.status === 'past_due') {
    patch.trial_ends_at = existing?.status === 'trialing' ? new Date().toISOString() : undefined
  }

  const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined))
  const { error } = await admin.from('tenant_billing').update(clean).eq('tenant_id', params.tenantId)
  if (error) return { sync, error: error.message }
  return { sync }
}

export async function markSubscriptionDeleted(
  tenantId: string,
  subscriptionId: string,
  eventCreated?: number | null
): Promise<'processed' | 'ignored'> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('tenant_billing')
    .select('stripe_subscription_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!subscriptionId || data?.stripe_subscription_id !== subscriptionId) {
    return 'ignored'
  }

  const patch: Record<string, unknown> = {
    status: 'canceled',
    ended_at: new Date().toISOString(),
    stripe_subscription_id: null,
    cancel_at_period_end: false,
  }
  if (typeof eventCreated === 'number') {
    patch.last_stripe_event_created = new Date(eventCreated * 1000).toISOString()
  }
  const { data: updated } = await admin
    .from('tenant_billing')
    .update(patch)
    .eq('tenant_id', tenantId)
    .eq('stripe_subscription_id', subscriptionId)
    .select('tenant_id')
    .maybeSingle()
  return updated ? 'processed' : 'ignored'
}
