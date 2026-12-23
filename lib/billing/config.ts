import { EXTRA_SEAT_PRICE_ENV, PLANS, type PlanKey, isPlanKey } from './plans'

export function billingConfigured(): boolean {
  if (!process.env.STRIPE_SECRET_KEY?.trim()) return false
  for (const plan of PLANS) {
    if (!process.env[plan.priceEnv]?.trim()) return false
  }
  return Boolean(process.env[EXTRA_SEAT_PRICE_ENV]?.trim())
}

export function priceIdForPlan(plan: PlanKey): string | null {
  const envName = PLANS.find((item) => item.key === plan)?.priceEnv
  if (!envName) return null
  return process.env[envName]?.trim() || null
}

export function extraSeatPriceId(): string | null {
  return process.env[EXTRA_SEAT_PRICE_ENV]?.trim() || null
}

export function planForPriceId(priceId: string | null | undefined): PlanKey | null {
  if (!priceId) return null
  for (const plan of PLANS) {
    const configured = process.env[plan.priceEnv]?.trim()
    if (configured && configured === priceId) return plan.key
  }
  return null
}

export function isExtraSeatPriceId(priceId: string | null | undefined): boolean {
  if (!priceId) return false
  return priceId === extraSeatPriceId()
}

export function parsePlanBody(value: unknown): PlanKey | null {
  return isPlanKey(value) ? value : null
}

export function billingNotConfiguredMessage(): string {
  return "Billing isn't set up yet"
}
