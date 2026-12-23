import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { billingConfigured, extraSeatPriceId } from '@/lib/billing/config'
import {
  billingUnavailableResponse,
  loadBillingState,
  requireBillingMaster,
} from '@/lib/billing/http'
import { includedSeatsForPlan, MAX_EXTRA_SEATS } from '@/lib/billing/plans'
import { getStripe } from '@/lib/billing/stripe'
import { seatsIdempotencyKey } from '@/lib/billing/webhook'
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
  if (!Number.isInteger(expectedCurrentExtraSeats) || expectedCurrentExtraSeats !== (state.extra_seats || 0)) {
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

  const subscription = await stripe.subscriptions.retrieve(String(row.stripe_subscription_id), {
    expand: ['items.data.price', 'latest_invoice'],
  })

  let seatItem: Stripe.SubscriptionItem | undefined
  for (const item of subscription.items.data) {
    const priceId = typeof item.price === 'string' ? item.price : item.price?.id
    if (priceId === seatPrice) seatItem = item
  }

  // Decreases take effect at next renewal — no mid-cycle credit.
  if (extraSeats < (state.extra_seats || 0)) {
    await admin
      .from('tenant_billing')
      .update({ pending_extra_seats: extraSeats })
      .eq('tenant_id', tenantId)

    const items: Stripe.SubscriptionUpdateParams.Item[] = []
    if (extraSeats > 0) {
      if (seatItem) items.push({ id: seatItem.id, quantity: extraSeats })
      else items.push({ price: seatPrice, quantity: extraSeats })
    } else if (seatItem) {
      items.push({ id: seatItem.id, deleted: true })
    }

    if (items.length) {
      await stripe.subscriptions.update(
        subscription.id,
        { items, proration_behavior: 'none' },
        { idempotencyKey: seatsIdempotencyKey(tenantId, `${requestId}-decrease`) }
      )
    }

    return NextResponse.json({
      status: 'scheduled',
      extraSeats,
      effectiveAt: state.current_period_end,
    })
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

  if (updated.pending_update || updated.status === 'incomplete' || updated.status === 'past_due') {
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
    .update({ extra_seats: appliedExtra, pending_extra_seats: null })
    .eq('tenant_id', tenantId)

  return NextResponse.json({ status: 'applied', extraSeats: appliedExtra })
}
