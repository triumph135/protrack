import type Stripe from 'stripe'
import { isExtraSeatPriceId, planForPriceId } from './config'
import { mapStripeSubscriptionStatus, type BillingStatus } from './access'
import type { PlanKey } from './plans'

export interface SyncedSubscription {
  status: BillingStatus
  planKey: PlanKey | null
  extraSeats: number
  stripePriceId: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  unknownPrice: boolean
}

export function subscriptionPeriodEnd(subscription: Stripe.Subscription): string | null {
  const top = (subscription as Stripe.Subscription & { current_period_end?: number }).current_period_end
  if (typeof top === 'number' && top > 0) {
    return new Date(top * 1000).toISOString()
  }
  const itemEnd = subscription.items?.data?.[0]
  const itemPeriod = itemEnd && 'current_period_end' in itemEnd
    ? (itemEnd as { current_period_end?: number }).current_period_end
    : undefined
  if (typeof itemPeriod === 'number' && itemPeriod > 0) {
    return new Date(itemPeriod * 1000).toISOString()
  }
  return null
}

export function syncFromSubscription(subscription: Stripe.Subscription): SyncedSubscription {
  let planKey: PlanKey | null = null
  let stripePriceId: string | null = null
  let extraSeats = 0
  let unknownPrice = false

  for (const item of subscription.items?.data || []) {
    const priceId = typeof item.price === 'string' ? item.price : item.price?.id
    if (!priceId) continue
    if (isExtraSeatPriceId(priceId)) {
      extraSeats = item.quantity ?? 0
      continue
    }
    const mapped = planForPriceId(priceId)
    if (mapped) {
      planKey = mapped
      stripePriceId = priceId
    } else {
      unknownPrice = true
    }
  }

  return {
    status: mapStripeSubscriptionStatus(subscription.status),
    planKey,
    extraSeats,
    stripePriceId,
    currentPeriodEnd: subscriptionPeriodEnd(subscription),
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    unknownPrice,
  }
}

export function resolveTenantIdFromEvent(event: Stripe.Event): string | null {
  const object = event.data.object as unknown as {
    metadata?: Record<string, string>
    client_reference_id?: string
    subscription_details?: { metadata?: Record<string, string> }
  }
  if (object.metadata?.tenant_id) return object.metadata.tenant_id
  if (typeof object.client_reference_id === 'string' && object.client_reference_id) {
    return object.client_reference_id
  }
  if (object.subscription_details?.metadata?.tenant_id) {
    return object.subscription_details.metadata.tenant_id
  }
  const parent = (event.data.object as { parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null }).parent
  if (parent?.subscription_details?.metadata?.tenant_id) {
    return parent.subscription_details.metadata.tenant_id
  }
  return null
}

function stripeObjectId(value: unknown): string | null {
  if (typeof value === 'string' && value) return value
  if (value && typeof value === 'object' && 'id' in value && typeof (value as { id?: unknown }).id === 'string') {
    return (value as { id: string }).id
  }
  return null
}

/** Stripe API 2026-02-25.clover puts the subscription on invoice.parent, not invoice.subscription. */
export function invoiceSubscriptionId(invoice: unknown): string | null {
  if (!invoice || typeof invoice !== 'object') return null
  const row = invoice as {
    subscription?: unknown
    parent?: { subscription_details?: { subscription?: unknown } | null } | null
  }
  return stripeObjectId(row.parent?.subscription_details?.subscription) || stripeObjectId(row.subscription)
}

export function shouldIgnoreOlderEvent(
  lastStripeEventCreated: string | null | undefined,
  eventCreatedUnix: number
): boolean {
  if (!lastStripeEventCreated) return false
  const last = new Date(lastStripeEventCreated).getTime()
  if (Number.isNaN(last)) return false
  return eventCreatedUnix * 1000 < last
}

export function seatsIdempotencyKey(tenantId: string, requestId: string): string {
  const safeRequest = requestId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'req'
  return `seats_${tenantId}_${safeRequest}`.slice(0, 255)
}

export function planIdempotencyKey(tenantId: string, requestId: string): string {
  const safeRequest = requestId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'req'
  return `plan_${tenantId}_${safeRequest}`.slice(0, 255)
}
