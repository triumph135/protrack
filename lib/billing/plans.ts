export type PlanKey = 'starter' | 'team' | 'shop'

export interface Plan {
  key: PlanKey
  name: string
  monthlyPriceCents: number
  includedSeats: number
  priceEnv: string
}

export const PLANS: readonly Plan[] = [
  { key: 'starter', name: 'Starter', monthlyPriceCents: 4900, includedSeats: 2, priceEnv: 'STRIPE_PRICE_STARTER' },
  { key: 'team', name: 'Team', monthlyPriceCents: 11900, includedSeats: 5, priceEnv: 'STRIPE_PRICE_TEAM' },
  { key: 'shop', name: 'Shop', monthlyPriceCents: 19900, includedSeats: 10, priceEnv: 'STRIPE_PRICE_SHOP' },
] as const

export const EXTRA_SEAT_PRICE_CENTS = 2500
export const EXTRA_SEAT_PRICE_ENV = 'STRIPE_PRICE_EXTRA_SEAT'
export const TRIAL_DAYS = 14
export const TRIAL_PAID_SEAT_CAP = 10
export const PAST_DUE_GRACE_DAYS = 7
export const MAX_EXTRA_SEATS = 500

export function planByKey(key: string | null | undefined): Plan | null {
  if (!key) return null
  return PLANS.find((plan) => plan.key === key) ?? null
}

export function includedSeatsForPlan(plan: string | null | undefined): number {
  return planByKey(plan)?.includedSeats ?? 0
}

export function isPlanKey(value: unknown): value is PlanKey {
  return value === 'starter' || value === 'team' || value === 'shop'
}

export function seatLimitForSubscription(planKey: string | null | undefined, extraSeats: number): number {
  return includedSeatsForPlan(planKey) + Math.max(0, extraSeats)
}

export function neededExtraSeats(planKey: PlanKey, committedPaidSeats: number): number {
  return Math.max(0, committedPaidSeats - includedSeatsForPlan(planKey))
}
