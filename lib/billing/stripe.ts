import Stripe from 'stripe'

const STRIPE_API_VERSION = '2026-02-25.clover' as const

let stripeClient: Stripe | null | undefined

/** Lazy Stripe client. Returns null when STRIPE_SECRET_KEY is unset. */
export function getStripe(): Stripe | null {
  if (stripeClient !== undefined) return stripeClient

  const key = process.env.STRIPE_SECRET_KEY?.trim()
  if (!key) {
    stripeClient = null
    return null
  }

  stripeClient = new Stripe(key, {
    apiVersion: STRIPE_API_VERSION,
    typescript: true,
  })
  return stripeClient
}

/** Test helper: reset the cached client between unit tests. */
export function resetStripeClientForTests(): void {
  stripeClient = undefined
}

export { STRIPE_API_VERSION }
