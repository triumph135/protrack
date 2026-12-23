import type { SyncedSubscription } from './webhook'

export function duplicateWebhookAck(status: string | null | undefined): boolean {
  return status === 'processed' || status === 'ignored'
}

export function unknownTenantIgnored(tenantId: string | null | undefined): boolean {
  return !tenantId
}

export function unknownPriceFails(sync: Pick<SyncedSubscription, 'unknownPrice' | 'planKey'>): boolean {
  return Boolean(sync.unknownPrice && !sync.planKey)
}

export function seatsChanged(expected: number, current: number): boolean {
  return expected !== current
}

export function seatUpdateNeedsAction(subscription: {
  pending_update?: unknown
  status?: string | null
}): boolean {
  return Boolean(subscription.pending_update) || subscription.status === 'incomplete' || subscription.status === 'past_due'
}

export function decreaseTakesEffectAtRenewal(): 'scheduled' {
  return 'scheduled'
}

const PLAN_RANK: Record<string, number> = { starter: 0, team: 1, shop: 2 }

export function isPlanDowngrade(currentPlan: string | null | undefined, nextPlan: string): boolean {
  if (!currentPlan || PLAN_RANK[currentPlan] == null || PLAN_RANK[nextPlan] == null) return false
  return PLAN_RANK[nextPlan] < PLAN_RANK[currentPlan]
}

/** A live Stripe subscription must be changed in place, never replaced by a second Checkout. */
export function stripeSubscriptionBlocksCheckout(status: string | null | undefined): boolean {
  return Boolean(status && status !== 'canceled' && status !== 'incomplete_expired')
}

export function subscriptionIdMatches(
  eventSubscriptionId: string | null | undefined,
  storedSubscriptionId: string | null | undefined
): boolean {
  return Boolean(eventSubscriptionId && storedSubscriptionId && eventSubscriptionId === storedSubscriptionId)
}

export function webhookClaimDecision(
  status: string | null | undefined
): 'insert' | 'ack' | 'retry' | 'in_flight' {
  if (!status) return 'insert'
  if (status === 'processed' || status === 'ignored') return 'ack'
  if (status === 'failed') return 'retry'
  return 'in_flight'
}
