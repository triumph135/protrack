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
import { MAX_EXTRA_SEATS } from '@/lib/billing/plans'
import { getStripe } from '@/lib/billing/stripe'
import { createServerSupabaseClient } from '@/lib/supabase-server'

export const runtime = 'nodejs'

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

  const liveStatuses = new Set(['active', 'past_due'])
  const hasLiveSub =
    typeof row?.stripe_subscription_id === 'string' &&
    row.stripe_subscription_id &&
    liveStatuses.has(String(state.status))

  if (hasLiveSub) {
    const subscription = await stripe.subscriptions.retrieve(String(row!.stripe_subscription_id), {
      expand: ['items.data.price'],
    })
    const planPrice = priceIdForPlan(plan)
    const seatPrice = extraSeatPriceId()
    if (!planPrice || !seatPrice) return billingUnavailableResponse()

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
      .update({ plan_key: plan, extra_seats: extra })
      .eq('tenant_id', tenantId)

    return NextResponse.json({ mode: 'updated', plan, extraSeats: extra })
  }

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
