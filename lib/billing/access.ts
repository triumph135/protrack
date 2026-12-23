import { PAST_DUE_GRACE_DAYS, TRIAL_DAYS, type PlanKey } from './plans'

export type BillingStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete'
  | 'incomplete_expired'
  | 'paused'
  | 'comped'

export type AccessLevel = 'full' | 'grace' | 'read_only'

export interface BillingState {
  status: BillingStatus | string | null
  plan_key: PlanKey | string | null
  access: AccessLevel
  reason: string | null
  trial_ends_at: string | null
  trial_days_left: number | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  past_due_since: string | null
  paid_seats_used: number
  paid_seats_reserved: number
  viewers: number
  seat_limit: number | null
  extra_seats: number
  included_seats: number
  enforcement_mode: 'off' | 'on' | string
  comped: boolean
  pending_extra_seats?: number | null
  pending_plan_key?: string | null
  is_billing_manager?: boolean
  configured?: boolean
  schemaPending?: boolean
}

export function trialDaysLeft(trialEndsAt: string | null | undefined, now = new Date()): number | null {
  if (!trialEndsAt) return null
  const end = new Date(trialEndsAt)
  if (Number.isNaN(end.getTime())) return null
  const ms = end.getTime() - now.getTime()
  if (ms <= 0) return 0
  return Math.ceil(ms / (24 * 60 * 60 * 1000))
}

export function trialBannerText(daysLeft: number | null, isMaster: boolean): string | null {
  if (daysLeft === null) return null
  if (daysLeft <= 0) {
    return isMaster
      ? 'Your company is read-only. Your data is safe. Choose a plan to keep editing.'
      : 'Your company is read-only. Your data is safe. Ask a Master to choose a plan.'
  }
  if (daysLeft === 1) return 'Your free trial ends today.'
  if (daysLeft <= 3) return `Your free trial ends in ${daysLeft} days.`
  return `Free trial: ${daysLeft} days left.`
}

export function mapStripeSubscriptionStatus(status: string): BillingStatus {
  switch (status) {
    case 'trialing':
      return 'trialing'
    case 'active':
      return 'active'
    case 'past_due':
      return 'past_due'
    case 'canceled':
      return 'canceled'
    case 'unpaid':
      return 'unpaid'
    case 'incomplete':
      return 'incomplete'
    case 'incomplete_expired':
      return 'incomplete_expired'
    case 'paused':
      return 'paused'
    default:
      return 'incomplete'
  }
}

export function emptyBillingState(overrides: Partial<BillingState> = {}): BillingState {
  return {
    status: null,
    plan_key: null,
    access: 'full',
    reason: null,
    trial_ends_at: null,
    trial_days_left: null,
    current_period_end: null,
    cancel_at_period_end: false,
    past_due_since: null,
    paid_seats_used: 0,
    paid_seats_reserved: 0,
    viewers: 0,
    seat_limit: null,
    extra_seats: 0,
    included_seats: 0,
    enforcement_mode: 'off',
    comped: false,
    ...overrides,
  }
}

export { PAST_DUE_GRACE_DAYS, TRIAL_DAYS }
