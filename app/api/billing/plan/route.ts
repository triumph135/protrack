import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { billingConfigured, extraSeatPriceId, parsePlanBody, priceIdForPlan } from '@/lib/billing/config'
import {
  billingUnavailableResponse,
  loadBillingState,
  requireBillingMaster,
} from '@/lib/billing/http'
import { neededExtraSeats, PLANS, type PlanKey } from '@/lib/billing/plans'
import { getStripe } from '@/lib/billing/stripe'
import { planIdempotencyKey } from '@/lib/billing/webhook'
import { seatUpdateNeedsAction } from '@/lib/billing/guards'
import {
  prepareImmediateSubscriptionChange,
  replacePlanAndSeats,
  scheduleChangeAtRenewal,
  scheduleItemsFromSubscription,
} from '@/lib/billing/schedule'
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
  const expectedCurrentPlan = parsePlanBody(body?.expectedCurrentPlan)
  const requestId = typeof body?.requestId === 'string' ? body.requestId : ''
  if (!plan) return NextResponse.json({ error: 'Choose a plan' }, { status: 400 })
  if (!requestId.trim()) return NextResponse.json({ error: 'requestId is required' }, { status: 400 })

  const tenantId = auth.user.tenant_id!
  const { state, row, schemaPending } = await loadBillingState(tenantId)
  if (schemaPending) {
    return NextResponse.json({ error: 'Database update pending', schemaPending: true }, { status: 503 })
  }
  if (state.comped || state.status === 'comped') {
    return NextResponse.json({ error: 'Complimentary plans cannot be changed here.' }, { status: 409 })
  }
  if (state.status !== 'active' || !row?.stripe_subscription_id) {
    return NextResponse.json({ error: 'Choose a plan first', code: 'CHOOSE_PLAN_FIRST' }, { status: 409 })
  }
  if (!expectedCurrentPlan || expectedCurrentPlan !== state.plan_key) {
    return NextResponse.json(
      { error: 'Plan changed in another window. Refresh and try again.', code: 'PLAN_CHANGED' },
      { status: 409 }
    )
  }

  const committed = (state.paid_seats_used || 0) + (state.paid_seats_reserved || 0)
  const minExtra = neededExtraSeats(plan, committed)
  const extraSeats =
    body?.extraSeats != null ? Math.max(Number(body.extraSeats), minExtra) : minExtra
  if (!Number.isInteger(extraSeats) || extraSeats < 0) {
    return NextResponse.json({ error: 'Invalid extraSeats' }, { status: 400 })
  }
  if (committed > neededExtraSeats(plan, committed) + (PLANS.find((p) => p.key === plan)?.includedSeats || 0)) {
    // unreachable — neededExtraSeats already covers; keep explicit downgrade refuse:
  }
  const included = PLANS.find((p) => p.key === plan)?.includedSeats || 0
  if (committed > included + extraSeats) {
    return NextResponse.json(
      {
        error: `You have ${committed} paid users (including pending invites). Deactivate users, revoke invites, or keep extra seats first.`,
        needed: committed,
      },
      { status: 409 }
    )
  }

  const currentIndex = PLANS.findIndex((p) => p.key === state.plan_key)
  const nextIndex = PLANS.findIndex((p) => p.key === plan)
  const isDowngrade = nextIndex < currentIndex

  const planPrice = priceIdForPlan(plan)
  const seatPrice = extraSeatPriceId()
  if (!planPrice || !seatPrice) return billingUnavailableResponse()

  let subscription: Stripe.Subscription = await stripe.subscriptions.retrieve(String(row.stripe_subscription_id), {
    expand: ['items.data.price', 'latest_invoice'],
  })

  const admin = createAdminClient()

  if (isDowngrade) {
    const currentPlanPrice = state.plan_key ? priceIdForPlan(state.plan_key as PlanKey) : null
    const nextItems = replacePlanAndSeats(scheduleItemsFromSubscription(subscription), {
      planPrice,
      seatPrice,
      extraSeats,
      currentPlanPrice,
    })
    const scheduled = await scheduleChangeAtRenewal({
      stripe,
      subscription,
      nextItems,
      idempotencyKey: planIdempotencyKey(tenantId, `${requestId}-down`),
    })
    await admin
      .from('tenant_billing')
      .update({ pending_plan_key: plan, pending_extra_seats: extraSeats })
      .eq('tenant_id', tenantId)
    return NextResponse.json({
      status: 'scheduled',
      plan,
      extraSeats,
      effectiveAt: scheduled.effectiveAt || state.current_period_end,
    })
  }

  subscription = await prepareImmediateSubscriptionChange({ stripe, subscription })

  const items: Stripe.SubscriptionUpdateParams.Item[] = []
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

  const updated = await stripe.subscriptions.update(
    subscription.id,
    {
      items,
      payment_behavior: 'pending_if_incomplete',
      proration_behavior: 'always_invoice',
      metadata: { tenant_id: tenantId },
    },
    { idempotencyKey: planIdempotencyKey(tenantId, requestId) }
  )

  if (seatUpdateNeedsAction(updated)) {
    const latest =
      typeof updated.latest_invoice === 'string'
        ? await stripe.invoices.retrieve(updated.latest_invoice)
        : updated.latest_invoice
    return NextResponse.json({
      status: 'requires_action',
      hostedInvoiceUrl: latest && typeof latest !== 'string' ? latest.hosted_invoice_url : null,
    })
  }

  await admin
    .from('tenant_billing')
    .update({
      plan_key: plan as PlanKey,
      extra_seats: extraSeats,
      pending_plan_key: null,
      pending_extra_seats: null,
      stripe_price_id: planPrice,
    })
    .eq('tenant_id', tenantId)

  return NextResponse.json({ status: 'applied', plan, extraSeats })
}
