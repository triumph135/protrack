import type { PlanKey } from './plans'
import { extraSeatPriceId, priceIdForPlan } from './config'
import { neededExtraSeats } from './plans'

export interface CheckoutParams {
  plan: PlanKey
  extraSeats: number
  tenantId: string
  customerId: string
  siteOrigin: string
}

export function buildCheckoutLineItems(plan: PlanKey, extraSeats: number): Array<{ price: string; quantity: number }> {
  const planPrice = priceIdForPlan(plan)
  if (!planPrice) throw new Error('Plan price is not configured')
  const items: Array<{ price: string; quantity: number }> = [{ price: planPrice, quantity: 1 }]
  if (extraSeats > 0) {
    const seatPrice = extraSeatPriceId()
    if (!seatPrice) throw new Error('Extra seat price is not configured')
    items.push({ price: seatPrice, quantity: extraSeats })
  }
  return items
}

export function resolveCheckoutExtraSeats(
  plan: PlanKey,
  requested: number | undefined,
  paidSeatsUsed: number,
  paidSeatsReserved: number
): { extra: number; needed: number } {
  const needed = neededExtraSeats(plan, paidSeatsUsed + paidSeatsReserved)
  const extra = Math.max(requested ?? needed, needed)
  return { extra, needed }
}

export function checkoutUrls(siteOrigin: string): { successUrl: string; cancelUrl: string } {
  const origin = siteOrigin.replace(/\/$/, '')
  return {
    successUrl: `${origin}/settings?tab=billing&checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${origin}/settings?tab=billing&checkout=cancel`,
  }
}

export function teamSeatReturnUrls(siteOrigin: string): { successUrl: string; cancelUrl: string } {
  const origin = siteOrigin.replace(/\/$/, '')
  return {
    successUrl: `${origin}/team?seatAdded=1`,
    cancelUrl: `${origin}/team?seatAdded=cancel`,
  }
}
