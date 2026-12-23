import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { appOrigin } from '@/lib/security'
import { billingConfigured, parsePlanBody, priceIdForPlan, extraSeatPriceId } from '@/lib/billing/config'
import {
  buildCheckoutLineItems,
  checkoutUrls,
  resolveCheckoutExtraSeats,
} from '@/lib/billing/checkout'
import {
  billingUnavailableResponse,
  ensureStripeCustomer,
  loadBillingState,
  requireBillingMaster,
} from '@/lib/billing/http'
import { MAX_EXTRA_SEATS, type PlanKey } from '@/lib/billing/plans'
import { getStripe } from '@/lib/billing/stripe'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { isPlanDowngrade, stripeSubscriptionBlocksCheckout } from '@/lib/billing/guards'
import {
  prepareImmediateSubscriptionChange,
  replacePlanAndSeats,
  scheduleChangeAtRenewal,
  scheduleItemsFromSubscription,
} from '@/lib/billing/schedule'
import type Stripe from 'stripe'

export const runtime = 'nodejs'

async function findBlockingSubscription(stripe: Stripe, customerId: string): Promise<Stripe.Subscription | null> {
  const listed = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
  return listed.data.find((subscription) => stripeSubscriptionBlocksCheckout(subscription.status)) || null
}

async function expireOpenCheckoutSessions(stripe: Stripe, customerId: string, tenantId: string): Promise<void> {
  const sessions = await stripe.checkout.sessions.list({ customer: customerId, status: 'open', limit: 20 })
  for (const session of sessions.data) {
    const sessionTenant = session.metadata?.tenant_id || session.client_reference_id
    if (sessionTenant && sessionTenant !== tenantId) continue
    await stripe.checkout.sessions.expire(session.id)
  }
}

export async function POST(request: Request) {
  const auth = await requireBillingMaster()
  if (auth.response) return auth.response
  if (!billingConfigured()) return billingUnavailableResponse()

  const stripe = getStripe()
  if (!stripe) return billingUnavailableResponse()

  const body = await request.json().catch(() => null)
  const plan = parsePlanBody(body?.plan)
  if (!plan) {
    return NextResponse.json({ error: 'Choose a plan' }, { status: 400 })
  }

  let requestedExtra: number | undefined
  if (body?.extraSeats != null) {
    const value = Number(body.extraSeats)
    if (!Number.isInteger(value) || value < 0 || value > MAX_EXTRA_SEATS) {
      return NextResponse.json({ error: 'extraSeats must be an integer between 0 and 500' }, { status: 400 })
    }
    requestedExtra = value
  }

  const tenantId = auth.user.tenant_id!
  const { state, row, schemaPending } = await loadBillingState(tenantId)
  if (schemaPending) {
    return NextResponse.json({ error: 'Database update pending', schemaPending: true }, { status: 503 })
  }
  if (state.comped || state.status === 'comped') {
    return NextResponse.json(
      { error: 'Your company is on a complimentary plan. Contact support to change it.' },
      { status: 409 }
    )
  }

  const { extra, needed } = resolveCheckoutExtraSeats(
    plan,
    requestedExtra,
    state.paid_seats_used || 0,
    state.paid_seats_reserved || 0
  )
  if (requestedExtra != null && requestedExtra < needed) {
    return NextResponse.json(
      { error: `You need at least ${needed} extra seats for your current paid users and invites.`, needed },
      { status: 409 }
    )
  }

  const supabase = await createServerSupabaseClient()
  const { data: tenant } = await supabase
    .from('tenants')
    .select('id, name, email')
    .eq('id', tenantId)
    .maybeSingle()

  const customerId = await ensureStripeCustomer({
    tenantId,
    tenantName: tenant?.name || 'ProTrack company',
    tenantEmail: tenant?.email || null,
    masterEmail: auth.user.email || null,
    existingCustomerId: typeof row?.stripe_customer_id === 'string' ? row.stripe_customer_id : null,
  })

  const storedSubscriptionId =
    typeof row?.stripe_subscription_id === 'string' && row.stripe_subscription_id
      ? row.stripe_subscription_id
      : null
  const blocking = await findBlockingSubscription(stripe, customerId)
  const subscriptionId = blocking?.id || storedSubscriptionId

  if (subscriptionId && (blocking || stripeSubscriptionBlocksCheckout(String(state.status)))) {
    let subscription: Stripe.Subscription = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['items.data.price', 'latest_invoice'],
    })
    if (!stripeSubscriptionBlocksCheckout(subscription.status)) {
      return NextResponse.json({ error: 'That subscription is no longer active. Refresh and try again.' }, { status: 409 })
    }

    const planPrice = priceIdForPlan(plan)
    const seatPrice = extraSeatPriceId()
    if (!planPrice || !seatPrice) return billingUnavailableResponse()

    const currentPlan = (state.plan_key || null) as PlanKey | null
    const currentExtra = state.extra_seats || 0
    const downgrade = isPlanDowngrade(currentPlan, plan) || extra < currentExtra

    if (downgrade) {
      const currentPlanPrice = currentPlan ? priceIdForPlan(currentPlan) : null
      const nextItems = replacePlanAndSeats(scheduleItemsFromSubscription(subscription), {
        planPrice,
        seatPrice,
        extraSeats: extra,
        currentPlanPrice,
      })
      const scheduled = await scheduleChangeAtRenewal({
        stripe,
        subscription,
        nextItems,
        idempotencyKey: `checkout_down_${tenantId}_${plan}_${extra}`.slice(0, 255),
      })
      const admin = createAdminClient()
      await admin
        .from('tenant_billing')
        .update({
          pending_plan_key: plan !== currentPlan ? plan : null,
          pending_extra_seats: extra !== currentExtra ? extra : null,
          stripe_subscription_id: subscription.id,
          stripe_customer_id: customerId,
        })
        .eq('tenant_id', tenantId)
      return NextResponse.json({
        mode: 'scheduled',
        plan,
        extraSeats: extra,
        effectiveAt: scheduled.effectiveAt || state.current_period_end,
      })
    }

    subscription = await prepareImmediateSubscriptionChange({ stripe, subscription })

    const items: Array<{ id?: string; price?: string; quantity?: number; deleted?: boolean }> = []
    let planItemId: string | undefined
    let seatItemId: string | undefined
    for (const item of subscription.items.data) {
      const priceId = typeof item.price === 'string' ? item.price : item.price?.id
      if (priceId === seatPrice) seatItemId = item.id
      else planItemId = item.id
    }
    if (planItemId) items.push({ id: planItemId, price: planPrice })
    else items.push({ price: planPrice, quantity: 1 })
    if (extra > 0) {
      if (seatItemId) items.push({ id: seatItemId, quantity: extra })
      else items.push({ price: seatPrice, quantity: extra })
    } else if (seatItemId) {
      items.push({ id: seatItemId, deleted: true })
    }

    await stripe.subscriptions.update(subscription.id, {
      items,
      proration_behavior: 'create_prorations',
      metadata: { tenant_id: tenantId },
    })

    const admin = createAdminClient()
    await admin
      .from('tenant_billing')
      .update({
        plan_key: plan,
        extra_seats: extra,
        pending_plan_key: null,
        pending_extra_seats: null,
        stripe_subscription_id: subscription.id,
        stripe_customer_id: customerId,
      })
      .eq('tenant_id', tenantId)

    return NextResponse.json({ mode: 'updated', plan, extraSeats: extra })
  }

  await expireOpenCheckoutSessions(stripe, customerId, tenantId)

  const urls = checkoutUrls(appOrigin(request))
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    client_reference_id: tenantId,
    line_items: buildCheckoutLineItems(plan, extra),
    allow_promotion_codes: true,
    success_url: urls.successUrl,
    cancel_url: urls.cancelUrl,
    subscription_data: {
      metadata: { tenant_id: tenantId },
    },
    metadata: { tenant_id: tenantId, plan },
  })

  if (!session.url) {
    return NextResponse.json({ error: 'Could not start checkout' }, { status: 500 })
  }

  return NextResponse.json({ mode: 'checkout', url: session.url })
}
