import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { billingConfigured, extraSeatPriceId, priceIdForPlan } from '@/lib/billing/config'
import {
  billingUnavailableResponse,
  loadBillingState,
  requireBillingMaster,
} from '@/lib/billing/http'
import { includedSeatsForPlan, MAX_EXTRA_SEATS } from '@/lib/billing/plans'
import { getStripe } from '@/lib/billing/stripe'
import { seatsIdempotencyKey } from '@/lib/billing/webhook'
import { seatUpdateNeedsAction, seatsChanged } from '@/lib/billing/guards'
import {
  prepareImmediateSubscriptionChange,
  replacePlanAndSeats,
  releaseSubscriptionSchedule,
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
  const extraSeats = Number(body?.extraSeats)
  const expectedCurrentExtraSeats = Number(body?.expectedCurrentExtraSeats)
  const requestId = typeof body?.requestId === 'string' ? body.requestId : ''

  if (!Number.isInteger(extraSeats) || extraSeats < 0 || extraSeats > MAX_EXTRA_SEATS) {
    return NextResponse.json({ error: 'extraSeats must be an integer between 0 and 500' }, { status: 400 })
  }
  if (!requestId.trim()) {
    return NextResponse.json({ error: 'requestId is required' }, { status: 400 })
  }

  const tenantId = auth.user.tenant_id!
  const { state, row, schemaPending } = await loadBillingState(tenantId)
  if (schemaPending) {
    return NextResponse.json({ error: 'Database update pending', schemaPending: true }, { status: 503 })
  }
  if (state.comped || state.status === 'comped') {
    return NextResponse.json({ error: 'Complimentary plans do not purchase seats.' }, { status: 409 })
  }
  if (state.status === 'past_due') {
    return NextResponse.json(
      { error: 'Update your payment method to add seats.', code: 'PAYMENT_PAST_DUE' },
      { status: 409 }
    )
  }
  if (state.status !== 'active' || !row?.stripe_subscription_id) {
    return NextResponse.json({ error: 'Choose a plan first', code: 'CHOOSE_PLAN_FIRST' }, { status: 409 })
  }
  if (state.cancel_at_period_end) {
    return NextResponse.json(
      {
        error: `Your plan is set to cancel on ${state.current_period_end || 'the renewal date'}. Resume your plan to add seats.`,
        code: 'CANCELING',
      },
      { status: 409 }
    )
  }
  if (!Number.isInteger(expectedCurrentExtraSeats) || seatsChanged(expectedCurrentExtraSeats, state.extra_seats || 0)) {
    return NextResponse.json(
      { error: 'Seats changed in another window. Refresh and try again.', code: 'SEATS_CHANGED' },
      { status: 409 }
    )
  }

  const included = includedSeatsForPlan(state.plan_key)
  const committed = (state.paid_seats_used || 0) + (state.paid_seats_reserved || 0)
  const minExtra = Math.max(0, committed - included)
  if (extraSeats < minExtra) {
    return NextResponse.json(
      {
        error: `You need at least ${minExtra} extra seats for your current paid users and invites.`,
        needed: minExtra,
      },
      { status: 409 }
    )
  }

  const admin = createAdminClient()
  const seatPrice = extraSeatPriceId()
  if (!seatPrice) return billingUnavailableResponse()

  let subscription: Stripe.Subscription = await stripe.subscriptions.retrieve(String(row.stripe_subscription_id), {
    expand: ['items.data.price', 'latest_invoice'],
  })

  const currentExtra = state.extra_seats || 0
  const pendingExtra = typeof row?.pending_extra_seats === 'number' ? row.pending_extra_seats : null
  const pendingPlan = typeof row?.pending_plan_key === 'string' ? row.pending_plan_key : null

  // Undo a pending reduction: keep the plan and seats already paid for this period.
  if ((pendingExtra != null || pendingPlan) && extraSeats === currentExtra) {
    await releaseSubscriptionSchedule({ stripe, subscription })
    await admin
      .from('tenant_billing')
      .update({ pending_extra_seats: null, pending_plan_key: null })
      .eq('tenant_id', tenantId)
    return NextResponse.json({ status: 'applied', extraSeats: currentExtra, undone: true })
  }

  // Decreases take effect at next renewal — current period stays as paid.
  if (extraSeats < currentExtra) {
    const planPrice = state.plan_key ? priceIdForPlan(state.plan_key as 'starter' | 'team' | 'shop') : null
    if (!planPrice) return billingUnavailableResponse()
    const nextItems = replacePlanAndSeats(scheduleItemsFromSubscription(subscription), {
      planPrice,
      seatPrice,
      extraSeats,
      currentPlanPrice: planPrice,
    })
    const scheduled = await scheduleChangeAtRenewal({
      stripe,
      subscription,
      nextItems,
      idempotencyKey: seatsIdempotencyKey(tenantId, `${requestId}-decrease`),
    })
    await admin
      .from('tenant_billing')
      .update({ pending_extra_seats: extraSeats })
      .eq('tenant_id', tenantId)

    return NextResponse.json({
      status: 'scheduled',
      extraSeats,
      effectiveAt: scheduled.effectiveAt || state.current_period_end,
    })
  }

  subscription = await prepareImmediateSubscriptionChange({ stripe, subscription })

  let seatItem: Stripe.SubscriptionItem | undefined
  for (const item of subscription.items.data) {
    const priceId = typeof item.price === 'string' ? item.price : item.price?.id
    if (priceId === seatPrice) seatItem = item
  }

  const items: Stripe.SubscriptionUpdateParams.Item[] = []
  if (extraSeats > 0) {
    if (seatItem) items.push({ id: seatItem.id, quantity: extraSeats })
    else items.push({ price: seatPrice, quantity: extraSeats })
  } else if (seatItem) {
    items.push({ id: seatItem.id, deleted: true })
  }

  const updated = await stripe.subscriptions.update(
    subscription.id,
    {
      items,
      payment_behavior: 'pending_if_incomplete',
      proration_behavior: 'always_invoice',
    },
    { idempotencyKey: seatsIdempotencyKey(tenantId, requestId) }
  )

  if (seatUpdateNeedsAction(updated)) {
    const latest =
      typeof updated.latest_invoice === 'string'
        ? await stripe.invoices.retrieve(updated.latest_invoice)
        : updated.latest_invoice
    const hostedInvoiceUrl =
      latest && typeof latest !== 'string' ? latest.hosted_invoice_url || null : null
    return NextResponse.json({
      status: 'requires_action',
      hostedInvoiceUrl,
    })
  }

  const refreshed = await stripe.subscriptions.retrieve(updated.id, { expand: ['items.data.price'] })
  let appliedExtra = 0
  for (const item of refreshed.items.data) {
    const priceId = typeof item.price === 'string' ? item.price : item.price?.id
    if (priceId === seatPrice) appliedExtra = item.quantity || 0
  }

  await admin
    .from('tenant_billing')
    .update({ extra_seats: appliedExtra, pending_extra_seats: null, pending_plan_key: null })
    .eq('tenant_id', tenantId)

  return NextResponse.json({ status: 'applied', extraSeats: appliedExtra })
}
