import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { createAdminClient } from '@/lib/supabase-admin'
import { billingConfigured } from '@/lib/billing/config'
import { billingUnavailableResponse } from '@/lib/billing/http'
import { getStripe } from '@/lib/billing/stripe'
import { applySubscriptionToTenant, markSubscriptionDeleted } from '@/lib/billing/sync'
import {
  invoiceSubscriptionId,
  resolveTenantIdFromEvent,
  shouldIgnoreOlderEvent,
} from '@/lib/billing/webhook'
import {
  duplicateWebhookAck,
  subscriptionIdMatches,
  unknownPriceFails,
  unknownTenantIgnored,
  webhookClaimDecision,
} from '@/lib/billing/guards'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  if (!billingConfigured() || !process.env.STRIPE_WEBHOOK_SECRET?.trim()) {
    return billingUnavailableResponse()
  }

  const stripe = getStripe()
  if (!stripe) return billingUnavailableResponse()

  const signature = request.headers.get('stripe-signature')
  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature' }, { status: 400 })
  }

  const rawBody = await request.text()
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET.trim())
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  const admin = createAdminClient()
  const claim = await claimBillingEvent(admin, event)
  if (claim === 'ack') {
    return NextResponse.json({ received: true })
  }
  if (claim === 'in_flight') {
    return NextResponse.json({ error: 'Event is already being processed' }, { status: 409 })
  }

  try {
    const result = await processEvent(stripe, admin, event)
    await admin
      .from('billing_events')
      .update({
        status: result.status,
        tenant_id: result.tenantId,
        error: result.error || null,
        processed_at: new Date().toISOString(),
      })
      .eq('id', event.id)

    if (result.status === 'failed') {
      return NextResponse.json({ error: result.error || 'Processing failed' }, { status: 500 })
    }
    return NextResponse.json({ received: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Processing failed'
    await admin
      .from('billing_events')
      .update({ status: 'failed', error: message, processed_at: new Date().toISOString() })
      .eq('id', event.id)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

async function claimBillingEvent(
  admin: ReturnType<typeof createAdminClient>,
  event: Stripe.Event
): Promise<'claimed' | 'ack' | 'in_flight'> {
  const row = {
    id: event.id,
    type: event.type,
    stripe_created: new Date(event.created * 1000).toISOString(),
    status: 'received',
    payload: { id: event.id, type: event.type, created: event.created },
  }
  const inserted = await admin.from('billing_events').insert(row).select('id').maybeSingle()
  if (!inserted.error) return 'claimed'

  const duplicate = inserted.error.code === '23505' || /duplicate|unique/i.test(inserted.error.message)
  if (!duplicate) throw new Error(inserted.error.message)

  const { data: existing } = await admin
    .from('billing_events')
    .select('status, received_at')
    .eq('id', event.id)
    .maybeSingle()

  const decision = webhookClaimDecision(existing?.status)
  if (decision === 'ack' || duplicateWebhookAck(existing?.status)) return 'ack'

  if (decision === 'retry') {
    const { data: retried } = await admin
      .from('billing_events')
      .update({ status: 'received', error: null, processed_at: null })
      .eq('id', event.id)
      .eq('status', 'failed')
      .select('id')
      .maybeSingle()
    return retried ? 'claimed' : 'in_flight'
  }

  const receivedAt = existing?.received_at ? Date.parse(existing.received_at) : NaN
  const stale = Number.isNaN(receivedAt) || Date.now() - receivedAt > 2 * 60 * 1000
  if (!stale) return 'in_flight'

  const { data: reclaimed } = await admin
    .from('billing_events')
    .update({ status: 'received', error: null, processed_at: null, received_at: new Date().toISOString() })
    .eq('id', event.id)
    .eq('status', 'received')
    .select('id')
    .maybeSingle()
  return reclaimed ? 'claimed' : 'in_flight'
}

async function processEvent(
  stripe: Stripe,
  admin: ReturnType<typeof createAdminClient>,
  event: Stripe.Event
): Promise<{ status: 'processed' | 'ignored' | 'failed'; tenantId: string | null; error?: string }> {
  let tenantId = resolveTenantIdFromEvent(event)

  if (!tenantId) {
    const object = event.data.object as { customer?: string | { id?: string } }
    const customerId = typeof object.customer === 'string' ? object.customer : object.customer?.id
    if (customerId) {
      const { data } = await admin
        .from('tenant_billing')
        .select('tenant_id, last_stripe_event_created')
        .eq('stripe_customer_id', customerId)
        .maybeSingle()
      tenantId = data?.tenant_id || null
    }
  }

  if (!tenantId || unknownTenantIgnored(tenantId)) {
    return { status: 'ignored', tenantId: null }
  }

  const { data: billing } = await admin
    .from('tenant_billing')
    .select('last_stripe_event_created, status, stripe_subscription_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session
      if (session.mode !== 'subscription') return { status: 'ignored', tenantId }
      const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id
      const subscriptionId =
        typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
      if (!subscriptionId) return { status: 'ignored', tenantId }
      const subscription = await stripe.subscriptions.retrieve(subscriptionId)
      const applied = await applySubscriptionToTenant({
        tenantId,
        subscription,
        customerId,
        eventCreated: event.created,
      })
      if (applied.error) return { status: 'failed', tenantId, error: applied.error }
      if (unknownPriceFails(applied.sync)) {
        return { status: 'failed', tenantId, error: 'Unknown Stripe price id on subscription' }
      }
      return { status: 'processed', tenantId }
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      if (shouldIgnoreOlderEvent(billing?.last_stripe_event_created, event.created)) {
        // Still re-fetch; only skip if refetch is older-shaped — we always apply refetch.
      }
      const subEvent = event.data.object as Stripe.Subscription
      const subscription = await stripe.subscriptions.retrieve(subEvent.id)
      const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id
      const applied = await applySubscriptionToTenant({
        tenantId,
        subscription,
        customerId,
        eventCreated: event.created,
      })
      if (applied.error) return { status: 'failed', tenantId, error: applied.error }
      if (unknownPriceFails(applied.sync)) {
        return { status: 'failed', tenantId, error: 'Unknown Stripe price id on subscription' }
      }
      return { status: 'processed', tenantId }
    }
    case 'customer.subscription.deleted': {
      const subEvent = event.data.object as Stripe.Subscription
      const outcome = await markSubscriptionDeleted(tenantId, subEvent.id, event.created)
      return { status: outcome, tenantId }
    }
    case 'invoice.paid': {
      const invoice = event.data.object as Stripe.Invoice
      const subscriptionId = invoiceSubscriptionId(invoice)
      if (!subscriptionIdMatches(subscriptionId, billing?.stripe_subscription_id)) {
        return { status: 'ignored', tenantId }
      }
      const subscription = await stripe.subscriptions.retrieve(subscriptionId!)
      if (subscription.status === 'active') {
        await admin.from('tenant_billing').update({ past_due_since: null, status: 'active' }).eq('tenant_id', tenantId)
      }
      return { status: 'processed', tenantId }
    }
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice
      const subscriptionId = invoiceSubscriptionId(invoice)
      if (!subscriptionIdMatches(subscriptionId, billing?.stripe_subscription_id)) {
        return { status: 'ignored', tenantId }
      }
      await admin
        .from('tenant_billing')
        .update({ past_due_since: new Date().toISOString() })
        .eq('tenant_id', tenantId)
        .eq('stripe_subscription_id', subscriptionId!)
        .is('past_due_since', null)
      return { status: 'processed', tenantId }
    }
    default:
      return { status: 'ignored', tenantId }
  }
}
