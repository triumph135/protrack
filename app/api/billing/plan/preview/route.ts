import { NextResponse } from 'next/server'
import { billingConfigured, extraSeatPriceId, parsePlanBody, priceIdForPlan } from '@/lib/billing/config'
import {
  billingUnavailableResponse,
  loadBillingState,
  requireBillingMaster,
} from '@/lib/billing/http'
import { neededExtraSeats, type PlanKey } from '@/lib/billing/plans'
import { monthlyTotalCents, recommendForSeatIncrease } from '@/lib/billing/pricing'
import { getStripe } from '@/lib/billing/stripe'
import type Stripe from 'stripe'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  const auth = await requireBillingMaster()
  if (auth.response) return auth.response
  if (!billingConfigured()) return billingUnavailableResponse()

  const stripe = getStripe()
  if (!stripe) return billingUnavailableResponse()

  const body = await request.json().catch(() => null)
  const plan = parsePlanBody(body?.plan)
  if (!plan) return NextResponse.json({ error: 'Choose a plan' }, { status: 400 })

  const { state, row, schemaPending } = await loadBillingState(auth.user.tenant_id!)
  if (schemaPending) {
    return NextResponse.json({ error: 'Database update pending', schemaPending: true }, { status: 503 })
  }
  if (state.status !== 'active' || !row?.stripe_subscription_id) {
    return NextResponse.json({ error: 'Choose a plan first', code: 'CHOOSE_PLAN_FIRST' }, { status: 409 })
  }

  const committed = (state.paid_seats_used || 0) + (state.paid_seats_reserved || 0)
  const extraSeats =
    body?.extraSeats != null ? Number(body.extraSeats) : neededExtraSeats(plan, committed)
  if (!Number.isInteger(extraSeats) || extraSeats < 0) {
    return NextResponse.json({ error: 'Invalid extraSeats' }, { status: 400 })
  }

  const currentPlan = (state.plan_key || 'starter') as PlanKey
  const recommendation = recommendForSeatIncrease(
    currentPlan,
    state.extra_seats || 0,
    Math.max(1, committed - ((state.included_seats || 0) + (state.extra_seats || 0)) || 1)
  )

  const planPrice = priceIdForPlan(plan)
  const seatPrice = extraSeatPriceId()
  if (!planPrice || !seatPrice) return billingUnavailableResponse()

  const subscription = await stripe.subscriptions.retrieve(String(row.stripe_subscription_id), {
    expand: ['items.data.price'],
  })

  const items: Stripe.InvoiceCreatePreviewParams.SubscriptionDetails.Item[] = []
  let planItemId: string | undefined
  let seatItemId: string | undefined
  for (const item of subscription.items.data) {
    const priceId = typeof item.price === 'string' ? item.price : item.price?.id
    if (priceId === seatPrice) seatItemId = item.id
    else planItemId = item.id
  }
  if (planItemId) items.push({ id: planItemId, price: planPrice })
  else items.push({ price: planPrice, quantity: 1 })
  if (extraSeats > 0) {
    if (seatItemId) items.push({ id: seatItemId, quantity: extraSeats })
    else items.push({ price: seatPrice, quantity: extraSeats })
  } else if (seatItemId) {
    items.push({ id: seatItemId, deleted: true })
  }

  let dueTodayCents = 0
  try {
    const preview = await stripe.invoices.createPreview({
      customer: String(row.stripe_customer_id),
      subscription: String(row.stripe_subscription_id),
      subscription_details: { items, proration_behavior: 'create_prorations' },
    })
    dueTodayCents = preview.amount_due ?? 0
  } catch {
    dueTodayCents = 0
  }

  return NextResponse.json({
    plan,
    extraSeats,
    dueTodayCents,
    newMonthlyCents: monthlyTotalCents(plan, extraSeats),
    nextRenewalAt: state.current_period_end,
    recommendation,
  })
}
