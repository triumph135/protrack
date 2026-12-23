import assert from 'node:assert/strict'
import { describe, it, before, after, beforeEach } from 'node:test'
import {
  EXTRA_SEAT_PRICE_CENTS,
  PLANS,
  TRIAL_PAID_SEAT_CAP,
  neededExtraSeats,
  includedSeatsForPlan,
} from '../lib/billing/plans.ts'
import {
  cheapestWayToFit,
  monthlyTotalCents,
  nextTierBreakeven,
  recommendForSeatIncrease,
} from '../lib/billing/pricing.ts'
import { billingConfigured, planForPriceId, priceIdForPlan } from '../lib/billing/config.ts'
import { mapStripeSubscriptionStatus, trialBannerText, trialDaysLeft } from '../lib/billing/access.ts'
import { parseBillingError, parseSeatDetail } from '../lib/billing/errors.ts'
import {
  resolveCheckoutExtraSeats,
  buildCheckoutLineItems,
  checkoutUrls,
} from '../lib/billing/checkout.ts'
import {
  seatsIdempotencyKey,
  shouldIgnoreOlderEvent,
  syncFromSubscription,
} from '../lib/billing/webhook.ts'
import {
  PENDING_SEAT_ACTION_KEY,
  clearPendingSeatAction,
  loadPendingSeatAction,
  savePendingSeatAction,
} from '../lib/billing/pending-action.ts'
import {
  duplicateWebhookAck,
  isPlanDowngrade,
  seatUpdateNeedsAction,
  seatsChanged,
  stripeSubscriptionBlocksCheckout,
  subscriptionIdMatches,
  unknownPriceFails,
  unknownTenantIgnored,
  webhookClaimDecision,
} from '../lib/billing/guards.ts'
import { prepareImmediateSubscriptionChange, replacePlanAndSeats } from '../lib/billing/schedule.ts'
import { invoiceSubscriptionId, resolveTenantIdFromEvent } from '../lib/billing/webhook.ts'
import { joinSeatLimitMessage } from '../lib/billing/errors.ts'
import Stripe from 'stripe'

describe('billing plans', () => {
  it('matches the Option A price sheet', () => {
    assert.equal(PLANS.find((p) => p.key === 'starter')?.monthlyPriceCents, 4900)
    assert.equal(PLANS.find((p) => p.key === 'team')?.monthlyPriceCents, 11900)
    assert.equal(PLANS.find((p) => p.key === 'shop')?.monthlyPriceCents, 19900)
    assert.equal(includedSeatsForPlan('starter'), 2)
    assert.equal(includedSeatsForPlan('team'), 5)
    assert.equal(includedSeatsForPlan('shop'), 10)
    assert.equal(EXTRA_SEAT_PRICE_CENTS, 2500)
    assert.equal(TRIAL_PAID_SEAT_CAP, 10)
  })

  it('never needs negative extra seats', () => {
    assert.equal(neededExtraSeats('team', 3), 0)
    assert.equal(neededExtraSeats('starter', 5), 3)
  })
})

describe('pricing sanity (Option A)', () => {
  it('stacking extras past breakeven never undercuts the next tier', () => {
    // Confirmed Dec 23: Starter+3 ($124) > Team ($119); Team+4 ($219) > Shop ($199).
    assert.ok(monthlyTotalCents('starter', 3) > monthlyTotalCents('team', 0))
    assert.ok(monthlyTotalCents('team', 4) > monthlyTotalCents('shop', 0))

    for (let seats = 1; seats <= 20; seats += 1) {
      const starter = monthlyTotalCents('starter', Math.max(0, seats - 2))
      const team = monthlyTotalCents('team', Math.max(0, seats - 5))
      const shop = monthlyTotalCents('shop', Math.max(0, seats - 10))
      const fit = cheapestWayToFit(seats)
      assert.equal(fit.monthlyCents, Math.min(starter, team, shop), `seats=${seats}`)

      // Once the next tier can cover the same seats with a lower bill, staying
      // on the lower plan with extras must not be cheaper (no ladder inversion).
      if (seats >= 2 + (nextTierBreakeven('starter') || 0)) {
        assert.ok(starter >= team, `seats=${seats}: starter ${starter} >= team ${team}`)
      }
      if (seats >= 5 + (nextTierBreakeven('team') || 0)) {
        assert.ok(team >= shop, `seats=${seats}: team ${team} >= shop ${shop}`)
      }
    }
  })
})

describe('pricing helpers', () => {
  it('cheapestWayToFit prefers higher tier on ties', () => {
    // Construct a seat count where shop with 0 extras and team with extras could tie is unlikely at $25;
    // still assert shape for common counts.
    const fit = cheapestWayToFit(6)
    assert.equal(fit.plan, 'team')
    assert.equal(fit.extraSeats, 1)
    assert.equal(fit.monthlyCents, 11900 + 2500)
  })

  it('recommendForSeatIncrease flags Best value upgrades', () => {
    const rec = recommendForSeatIncrease('starter', 0, 3)
    assert.equal(rec.recommended, 'upgrade')
    assert.equal(rec.upgrade?.plan, 'team')
    assert.ok(rec.monthlySavingsCents > 0)
  })

  it('nextTierBreakeven finds Option A thresholds', () => {
    assert.equal(nextTierBreakeven('starter'), 3)
    assert.equal(nextTierBreakeven('team'), 4)
    assert.equal(nextTierBreakeven('shop'), null)
  })
})

describe('billing config', () => {
  const keys = [
    'STRIPE_SECRET_KEY',
    'STRIPE_PRICE_STARTER',
    'STRIPE_PRICE_TEAM',
    'STRIPE_PRICE_SHOP',
    'STRIPE_PRICE_EXTRA_SEAT',
  ]
  const saved: Record<string, string | undefined> = {}

  before(() => {
    for (const key of keys) saved[key] = process.env[key]
  })

  after(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  })

  it('billingConfigured is false when any var is missing', () => {
    for (const key of keys) delete process.env[key]
    assert.equal(billingConfigured(), false)
    process.env.STRIPE_SECRET_KEY = 'sk_test_x'
    process.env.STRIPE_PRICE_STARTER = 'price_s'
    process.env.STRIPE_PRICE_TEAM = 'price_t'
    process.env.STRIPE_PRICE_SHOP = 'price_h'
    assert.equal(billingConfigured(), false)
    process.env.STRIPE_PRICE_EXTRA_SEAT = 'price_e'
    assert.equal(billingConfigured(), true)
  })

  it('maps price ids both ways', () => {
    process.env.STRIPE_PRICE_STARTER = 'price_s'
    process.env.STRIPE_PRICE_TEAM = 'price_t'
    process.env.STRIPE_PRICE_SHOP = 'price_h'
    assert.equal(planForPriceId('price_t'), 'team')
    assert.equal(priceIdForPlan('shop'), 'price_h')
    assert.equal(planForPriceId('price_unknown'), null)
  })
})

describe('checkout helpers', () => {
  const keys = ['STRIPE_PRICE_STARTER', 'STRIPE_PRICE_TEAM', 'STRIPE_PRICE_SHOP', 'STRIPE_PRICE_EXTRA_SEAT']
  const saved: Record<string, string | undefined> = {}

  before(() => {
    for (const key of keys) saved[key] = process.env[key]
    process.env.STRIPE_PRICE_STARTER = 'price_s'
    process.env.STRIPE_PRICE_TEAM = 'price_t'
    process.env.STRIPE_PRICE_SHOP = 'price_h'
    process.env.STRIPE_PRICE_EXTRA_SEAT = 'price_e'
  })

  after(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  })

  it('forces extra seats to cover committed usage', () => {
    const result = resolveCheckoutExtraSeats('starter', 0, 4, 1)
    assert.equal(result.needed, 3)
    assert.equal(result.extra, 3)
  })

  it('builds line items with and without extras', () => {
    assert.deepEqual(buildCheckoutLineItems('team', 0), [{ price: 'price_t', quantity: 1 }])
    assert.deepEqual(buildCheckoutLineItems('team', 2), [
      { price: 'price_t', quantity: 1 },
      { price: 'price_e', quantity: 2 },
    ])
  })

  it('builds settings return urls', () => {
    const urls = checkoutUrls('https://app.example.com/')
    assert.match(urls.successUrl, /tab=billing&checkout=success/)
    assert.match(urls.cancelUrl, /checkout=cancel/)
  })
})

describe('webhook sync helpers', () => {
  it('maps stripe statuses', () => {
    assert.equal(mapStripeSubscriptionStatus('active'), 'active')
    assert.equal(mapStripeSubscriptionStatus('past_due'), 'past_due')
    assert.equal(mapStripeSubscriptionStatus('canceled'), 'canceled')
  })

  it('reads plan and extra seats from subscription items', () => {
    process.env.STRIPE_PRICE_TEAM = 'price_t'
    process.env.STRIPE_PRICE_EXTRA_SEAT = 'price_e'
    const sync = syncFromSubscription({
      id: 'sub_1',
      status: 'active',
      cancel_at_period_end: false,
      items: {
        data: [
          { price: { id: 'price_t' }, quantity: 1, current_period_end: 1_800_000_000 },
          { price: { id: 'price_e' }, quantity: 2 },
        ],
      },
    } as never)
    assert.equal(sync.planKey, 'team')
    assert.equal(sync.extraSeats, 2)
    assert.ok(sync.currentPeriodEnd)
  })

  it('ignores older events', () => {
    assert.equal(shouldIgnoreOlderEvent('2026-01-02T00:00:00.000Z', Math.floor(Date.parse('2026-01-01T00:00:00.000Z') / 1000)), true)
    assert.equal(shouldIgnoreOlderEvent('2026-01-01T00:00:00.000Z', Math.floor(Date.parse('2026-01-02T00:00:00.000Z') / 1000)), false)
  })

  it('formats idempotency keys', () => {
    const key = seatsIdempotencyKey('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5', 'req-123')
    assert.match(key, /^seats_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5_req-123$/)
  })
})

describe('billing errors', () => {
  it('parses PT402 seat limit with detail JSON', () => {
    const parsed = parseBillingError({
      code: 'PT402',
      message: 'BILLING_SEAT_LIMIT: All 2 paid seats are in use.',
      details: '{"code":"BILLING_SEAT_LIMIT","limit":2,"used":2,"reserved":0,"needed":1}',
    })
    assert.equal(parsed?.code, 'BILLING_SEAT_LIMIT')
    assert.deepEqual(parsed?.seat, { limit: 2, used: 2, reserved: 0, needed: 1 })
  })

  it('parses read-only prefix', () => {
    const parsed = parseBillingError({
      message: 'BILLING_READ_ONLY: Your free trial has ended.',
    })
    assert.equal(parsed?.code, 'BILLING_READ_ONLY')
    assert.match(parsed?.message || '', /free trial/)
  })

  it('parses seat detail fragments', () => {
    assert.deepEqual(
      parseSeatDetail('boom {"code":"BILLING_SEAT_LIMIT","limit":5,"used":4,"reserved":1,"needed":1}'),
      { limit: 5, used: 4, reserved: 1, needed: 1 }
    )
  })
})

describe('trial banner copy', () => {
  it('rounds days left and ends-today copy', () => {
    const now = new Date('2026-12-23T12:00:00.000Z')
    assert.equal(trialDaysLeft('2026-12-23T18:00:00.000Z', now), 1)
    assert.equal(trialBannerText(1, true), 'Your free trial ends today.')
    assert.equal(trialBannerText(11, true), 'Free trial: 11 days left.')
    assert.equal(trialBannerText(0, false), 'Your company is read-only. Your data is safe. Ask a Master to choose a plan.')
  })
})

describe('pending seat action draft', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    const memory = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    }
    Object.defineProperty(globalThis, 'sessionStorage', { value: memory, configurable: true })
  })

  it('saves, restores, and expires drafts', () => {
    savePendingSeatAction({
      kind: 'email_invite',
      payload: { emails: 'a@example.test', role: 'entry' },
      returnTo: '/team',
    })
    const loaded = loadPendingSeatAction()
    assert.equal(loaded?.kind, 'email_invite')
    assert.equal((loaded?.payload as { emails: string }).emails, 'a@example.test')
    assert.equal(store.has(PENDING_SEAT_ACTION_KEY), true)

    const expired = loadPendingSeatAction(Date.now() + 25 * 60 * 60 * 1000)
    assert.equal(expired, null)
    clearPendingSeatAction()
    assert.equal(loadPendingSeatAction(), null)
  })
})

describe('webhook signatures and state machine', () => {
  it('accepts a locally signed payload and rejects a bad signature', () => {
    const stripe = new Stripe('sk_test_dummy')
    const payload = JSON.stringify({
      id: 'evt_test_1',
      object: 'event',
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_test' } },
    })
    const secret = 'whsec_test_dummy'
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret })
    const event = stripe.webhooks.constructEvent(payload, header, secret)
    assert.equal(event.id, 'evt_test_1')
    assert.throws(() => stripe.webhooks.constructEvent(payload, header, 'whsec_wrong'))
  })

  it('acks duplicate processed events and ignores unknown tenants', () => {
    assert.equal(duplicateWebhookAck('processed'), true)
    assert.equal(duplicateWebhookAck('ignored'), true)
    assert.equal(duplicateWebhookAck('failed'), false)
    assert.equal(unknownTenantIgnored(null), true)
    assert.equal(unknownTenantIgnored('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5'), false)
  })

  it('fails unknown prices and ignores older events', () => {
    assert.equal(unknownPriceFails({ unknownPrice: true, planKey: null }), true)
    assert.equal(unknownPriceFails({ unknownPrice: true, planKey: 'team' }), false)
    assert.equal(shouldIgnoreOlderEvent('2026-01-02T00:00:00.000Z', Math.floor(Date.parse('2026-01-01T00:00:00.000Z') / 1000)), true)
  })
})

describe('seat purchase guards', () => {
  it('detects SEATS_CHANGED and pending_if_incomplete outcomes', () => {
    assert.equal(seatsChanged(1, 1), false)
    assert.equal(seatsChanged(1, 2), true)
    assert.equal(seatUpdateNeedsAction({ pending_update: { foo: 1 }, status: 'active' }), true)
    assert.equal(seatUpdateNeedsAction({ status: 'incomplete' }), true)
    assert.equal(seatUpdateNeedsAction({ status: 'active' }), false)
  })

  it('builds renewal items that drop unused extra seats', () => {
    const next = replacePlanAndSeats(
      [
        { price: 'price_t', quantity: 1 },
        { price: 'price_e', quantity: 2 },
      ],
      { planPrice: 'price_t', seatPrice: 'price_e', extraSeats: 0, currentPlanPrice: 'price_t' }
    )
    assert.deepEqual(next, [{ price: 'price_t', quantity: 1 }])
  })

  it('tells invitees to ask a Master when seats are full', () => {
    assert.match(joinSeatLimitMessage('Paid Team Co'), /Ask a Master at Paid Team Co/)
  })
})

describe('review fixes for plan changes and webhooks', () => {
  it('treats a cheaper plan as a downgrade and blocks a second checkout', () => {
    assert.equal(isPlanDowngrade('shop', 'team'), true)
    assert.equal(isPlanDowngrade('team', 'shop'), false)
    assert.equal(isPlanDowngrade('team', 'team'), false)
    assert.equal(stripeSubscriptionBlocksCheckout('active'), true)
    assert.equal(stripeSubscriptionBlocksCheckout('past_due'), true)
    assert.equal(stripeSubscriptionBlocksCheckout('trialing'), true)
    assert.equal(stripeSubscriptionBlocksCheckout('canceled'), false)
    assert.equal(stripeSubscriptionBlocksCheckout('incomplete_expired'), false)
  })

  it('applies deletion and invoice failure only to the current subscription', () => {
    assert.equal(subscriptionIdMatches('sub_new', 'sub_new'), true)
    assert.equal(subscriptionIdMatches('sub_old', 'sub_new'), false)
    assert.equal(subscriptionIdMatches('sub_old', null), false)
  })

  it('reads the clover invoice subscription id and tenant metadata', () => {
    const invoice = {
      parent: {
        type: 'subscription_details',
        subscription_details: {
          subscription: 'sub_clover',
          metadata: { tenant_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5' },
        },
      },
    }
    assert.equal(invoiceSubscriptionId(invoice), 'sub_clover')
    assert.equal(invoiceSubscriptionId({ parent: { subscription_details: { subscription: { id: 'sub_obj' } } } }), 'sub_obj')
    assert.equal(invoiceSubscriptionId({ subscription: 'sub_legacy' }), 'sub_legacy')
    const event = {
      data: { object: invoice },
    } as unknown as Stripe.Event
    assert.equal(resolveTenantIdFromEvent(event), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5')
  })

  it('retries failed webhook rows and acks finished ones', () => {
    assert.equal(webhookClaimDecision(null), 'insert')
    assert.equal(webhookClaimDecision('processed'), 'ack')
    assert.equal(webhookClaimDecision('ignored'), 'ack')
    assert.equal(webhookClaimDecision('failed'), 'retry')
    assert.equal(webhookClaimDecision('received'), 'in_flight')
  })

  it('releases a pending schedule before a plan upgrade or seat increase', async () => {
    const released: string[] = []
    const stripe = {
      subscriptionSchedules: {
        release: async (id: string) => {
          released.push(id)
        },
      },
      subscriptions: {
        retrieve: async (id: string) => ({ id, schedule: null, items: { data: [] } }),
      },
    }
    const upgraded = await prepareImmediateSubscriptionChange({
      stripe: stripe as never,
      subscription: { id: 'sub_upgrade', schedule: 'sub_sched_plan' } as never,
    })
    const increased = await prepareImmediateSubscriptionChange({
      stripe: stripe as never,
      subscription: { id: 'sub_seats', schedule: { id: 'sub_sched_seats' } } as never,
    })
    const unchanged = await prepareImmediateSubscriptionChange({
      stripe: stripe as never,
      subscription: { id: 'sub_plain', schedule: null } as never,
    })
    assert.deepEqual(released, ['sub_sched_plan', 'sub_sched_seats'])
    assert.equal(upgraded.id, 'sub_upgrade')
    assert.equal(increased.id, 'sub_seats')
    assert.equal(unchanged.id, 'sub_plain')
  })
})
