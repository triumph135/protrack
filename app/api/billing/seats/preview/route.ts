import { NextResponse } from 'next/server'
import { billingConfigured, extraSeatPriceId, priceIdForPlan } from '@/lib/billing/config'
import {
  billingUnavailableResponse,
  loadBillingState,
  requireBillingMaster,
} from '@/lib/billing/http'
import { monthlyTotalCents } from '@/lib/billing/pricing'
import { MAX_EXTRA_SEATS, type PlanKey } from '@/lib/billing/plans'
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
  const { state, row, schemaPending } = await loadBillingState(auth.user.tenant_id!)
  if (schemaPending) {
    return NextResponse.json({ error: 'Database update pending', schemaPending: true }, { status: 503 })
  }
  if (state.status !== 'active' || !row?.stripe_subscription_id) {
    return NextResponse.json({ error: 'Choose a plan first', code: 'CHOOSE_PLAN_FIRST' }, { status: 409 })
  }

  let targetExtra = state.extra_seats || 0
  if (body?.extraSeats != null) {
    targetExtra = Number(body.extraSeats)
  } else if (body?.addSeats != null) {
    targetExtra = (state.extra_seats || 0) + Number(body.addSeats)
  }
  if (!Number.isInteger(targetExtra) || targetExtra < 0 || targetExtra > MAX_EXTRA_SEATS) {
    return NextResponse.json({ error: 'Invalid seat quantity' }, { status: 400 })
  }

  const planKey = (state.plan_key || 'starter') as PlanKey
  const subscription = await stripe.subscriptions.retrieve(String(row.stripe_subscription_id), {
    expand: ['items.data.price'],
  })
  const seatPrice = extraSeatPriceId()
  const planPrice = priceIdForPlan(planKey)
  if (!seatPrice || !planPrice) return billingUnavailableResponse()

  const items: Stripe.InvoiceCreatePreviewParams.SubscriptionDetails.Item[] = []
  let seatItemId: string | undefined
  for (const item of subscription.items.data) {
    const priceId = typeof item.price === 'string' ? item.price : item.price?.id
    if (priceId === seatPrice) {
      seatItemId = item.id
      continue
    }
    items.push({ id: item.id, quantity: item.quantity || 1 })
  }
  if (targetExtra > 0) {
    if (seatItemId) items.push({ id: seatItemId, quantity: targetExtra })
    else items.push({ price: seatPrice, quantity: targetExtra })
  } else if (seatItemId) {
    items.push({ id: seatItemId, deleted: true })
  }

  let preview: Stripe.Invoice
  try {
    preview = await stripe.invoices.createPreview({
      customer: String(row.stripe_customer_id),
      subscription: String(row.stripe_subscription_id),
      subscription_details: {
        items,
        proration_behavior: 'create_prorations',
      },
    })
  } catch {
    // Older SDK fallback
    const upcoming = await (stripe.invoices as unknown as {
      retrieveUpcoming: (params: Record<string, unknown>) => Promise<Stripe.Invoice>
    }).retrieveUpcoming({
      customer: String(row.stripe_customer_id),
      subscription: String(row.stripe_subscription_id),
      subscription_items: items,
      subscription_proration_behavior: 'create_prorations',
    })
    preview = upcoming
  }

  return NextResponse.json({
    dueTodayCents: preview.amount_due ?? 0,
    currency: preview.currency || 'usd',
    newMonthlyCents: monthlyTotalCents(planKey, targetExtra),
    nextRenewalAt: state.current_period_end,
    prorationDate: preview.created ? new Date(preview.created * 1000).toISOString() : null,
    extraSeats: targetExtra,
  })
}
