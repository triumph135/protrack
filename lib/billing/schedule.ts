import type Stripe from 'stripe'
import { subscriptionPeriodEnd } from './webhook'

export interface ScheduleItem {
  price: string
  quantity: number
}

export function scheduleItemsFromSubscription(subscription: Stripe.Subscription): ScheduleItem[] {
  const items: ScheduleItem[] = []
  for (const item of subscription.items?.data || []) {
    const price = typeof item.price === 'string' ? item.price : item.price?.id
    if (!price) continue
    items.push({ price, quantity: item.quantity ?? 1 })
  }
  return items
}

export function replacePlanAndSeats(
  items: ScheduleItem[],
  params: { planPrice: string; seatPrice: string; extraSeats: number; currentPlanPrice?: string | null }
): ScheduleItem[] {
  const next: ScheduleItem[] = []
  let sawPlan = false
  for (const item of items) {
    if (item.price === params.seatPrice) continue
    if (!sawPlan && (item.price === params.currentPlanPrice || item.price === params.planPrice || !params.currentPlanPrice)) {
      next.push({ price: params.planPrice, quantity: 1 })
      sawPlan = true
      continue
    }
    if (item.price === params.currentPlanPrice) continue
    next.push(item)
  }
  if (!sawPlan) next.unshift({ price: params.planPrice, quantity: 1 })
  if (params.extraSeats > 0) next.push({ price: params.seatPrice, quantity: params.extraSeats })
  return next
}

export function periodEndUnix(subscription: Stripe.Subscription): number | null {
  const iso = subscriptionPeriodEnd(subscription)
  if (!iso) return null
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  return Math.floor(ms / 1000)
}

export function subscriptionScheduleId(subscription: Stripe.Subscription): string | null {
  const schedule = (subscription as Stripe.Subscription & { schedule?: string | { id?: string } | null }).schedule
  if (!schedule) return null
  return typeof schedule === 'string' ? schedule : schedule.id || null
}

/** Keep the current period as paid, then apply the lower quantity or cheaper plan at renewal. */
export async function scheduleChangeAtRenewal(params: {
  stripe: Stripe
  subscription: Stripe.Subscription
  nextItems: ScheduleItem[]
  idempotencyKey: string
}): Promise<{ scheduleId: string; effectiveAt: string | null }> {
  const endUnix = periodEndUnix(params.subscription)
  if (!endUnix) {
    throw new Error('Could not read the current billing period end')
  }

  const currentItems = scheduleItemsFromSubscription(params.subscription)
  let scheduleId = subscriptionScheduleId(params.subscription)
  if (!scheduleId) {
    const created = await params.stripe.subscriptionSchedules.create(
      { from_subscription: params.subscription.id },
      { idempotencyKey: `${params.idempotencyKey}-create`.slice(0, 255) }
    )
    scheduleId = created.id
  }

  const schedule = await params.stripe.subscriptionSchedules.retrieve(scheduleId)
  const phaseStart = schedule.phases?.[0]?.start_date
  await params.stripe.subscriptionSchedules.update(
    scheduleId,
    {
      end_behavior: 'release',
      phases: [
        {
          items: currentItems,
          start_date: phaseStart,
          end_date: endUnix,
          proration_behavior: 'none',
        },
        {
          items: params.nextItems,
          proration_behavior: 'none',
        },
      ],
    },
    { idempotencyKey: `${params.idempotencyKey}-update`.slice(0, 255) }
  )

  return {
    scheduleId,
    effectiveAt: new Date(endUnix * 1000).toISOString(),
  }
}

export async function releaseSubscriptionSchedule(params: {
  stripe: Stripe
  subscription: Stripe.Subscription
}): Promise<void> {
  const scheduleId = subscriptionScheduleId(params.subscription)
  if (!scheduleId) return
  await params.stripe.subscriptionSchedules.release(scheduleId)
}

/**
 * Stripe rejects subscriptions.update while a schedule is attached.
 * Release it, then re-read the subscription before an immediate change.
 */
export async function prepareImmediateSubscriptionChange(params: {
  stripe: Stripe
  subscription: Stripe.Subscription
}): Promise<Stripe.Subscription> {
  if (!subscriptionScheduleId(params.subscription)) return params.subscription
  await releaseSubscriptionSchedule(params)
  return params.stripe.subscriptions.retrieve(params.subscription.id, {
    expand: ['items.data.price', 'latest_invoice'],
  })
}
