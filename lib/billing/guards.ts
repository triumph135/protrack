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
