'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import Card from '@/components/ui/Card'
import { Button } from '@/components/ui/button'
import { Badge, Notice } from '@/components/ui/feedback'
import { useBilling } from '@/contexts/BillingContext'
import { EXTRA_SEAT_PRICE_CENTS, PLANS, neededExtraSeats, planByKey, type PlanKey } from '@/lib/billing/plans'
import { cheapestWayToFit, formatUsdFromCents, monthlyTotalCents } from '@/lib/billing/pricing'
import { loadPreferredPlan } from '@/lib/billing/pending-action'
import { newRequestId, postBilling, previewSeats, redirectUrl } from './client'

function pendingChangeNotice(
  pendingPlan: string | null | undefined,
  pendingExtra: number | null | undefined,
  currentPlan: string | null | undefined
) {
  const planName = pendingPlan && pendingPlan !== currentPlan ? planByKey(pendingPlan)?.name : null
  if (planName && pendingExtra != null) {
    return `Pending change to ${planName} with ${pendingExtra} extra seats on renewal.`
  }
  if (planName) return `Pending change to ${planName} on renewal.`
  return `Pending reduction to ${pendingExtra ?? 0} extra seats on renewal.`
}

function statusLabel(state: {
  status: string | null
  access: string
  trial_days_left: number | null
  cancel_at_period_end: boolean
  current_period_end: string | null
  comped: boolean
}) {
  if (state.comped || state.status === 'comped') return 'Complimentary'
  if (state.access === 'read_only') return 'Read-only'
  if (state.status === 'trialing') {
    const days = state.trial_days_left ?? 0
    return days > 0 ? `Trial · ${days} day${days === 1 ? '' : 's'} left` : 'Trial ended'
  }
  if (state.status === 'past_due') return 'Payment past due'
  if (state.status === 'canceled') return 'Canceled'
  if (state.status === 'active') return 'Active'
  return state.status || 'Unknown'
}

export function previewBillingState(overrides: Partial<ReturnType<typeof useBilling>['state']> = {}) {
  return {
    status: null,
    plan_key: null,
    access: 'full' as const,
    reason: null,
    trial_ends_at: null,
    trial_days_left: null,
    current_period_end: null,
    cancel_at_period_end: false,
    past_due_since: null,
    paid_seats_used: 0,
    paid_seats_reserved: 0,
    viewers: 0,
    seat_limit: null,
    extra_seats: 0,
    included_seats: 0,
    enforcement_mode: 'on',
    comped: false,
    pending_extra_seats: null,
    pending_plan_key: null,
    is_billing_manager: true,
    configured: true,
    schemaPending: false,
    ...overrides,
  }
}

export default function BillingSettings({
  previewState,
}: {
  previewState?: ReturnType<typeof previewBillingState> | null
} = {}) {
  const live = useBilling()
  const state = previewState ?? live.state
  const refresh = live.refresh
  const configured = previewState ? Boolean(previewState.configured) : live.configured
  const schemaPending = previewState ? Boolean(previewState.schemaPending) : live.schemaPending
  const isBillingManager = previewState ? Boolean(previewState.is_billing_manager) : live.isBillingManager
  const searchParams = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [seatPreview, setSeatPreview] = useState<{ dueTodayCents: number; newMonthlyCents: number } | null>(null)
  const preferred = typeof window === 'undefined' ? null : loadPreferredPlan()
  const best = useMemo(
    () => cheapestWayToFit((state.paid_seats_used || 0) + (state.paid_seats_reserved || 0) || 1),
    [state.paid_seats_used, state.paid_seats_reserved]
  )

  useEffect(() => {
    const checkout = searchParams.get('checkout')
    if (checkout === 'success') {
      toast.success('Payment received. Your plan will update in a moment.')
      let tries = 0
      const timer = setInterval(() => {
        tries += 1
        void refresh()
        if (tries >= 8) clearInterval(timer)
      }, 2000)
      return () => clearInterval(timer)
    }
    if (checkout === 'cancel') toast.message('Checkout canceled. No charge was made.')
  }, [searchParams, refresh])

  useEffect(() => {
    if (state.status === 'active' && configured) {
      void previewSeats(1).then((result) => {
        if (result) setSeatPreview({ dueTodayCents: result.dueTodayCents, newMonthlyCents: result.newMonthlyCents })
      })
    }
  }, [state.status, state.extra_seats, configured])

  if (!isBillingManager) {
    return <Notice>Only Masters can manage billing.</Notice>
  }

  if (schemaPending) {
    return <Notice>Database update pending. Billing turns on after the Phase 3 migration.</Notice>
  }

  const committed = (state.paid_seats_used || 0) + (state.paid_seats_reserved || 0)
  const seatLimit = state.seat_limit
  const plan = planByKey(state.plan_key)
  const unusedExtra = Math.max(0, (state.extra_seats || 0) - Math.max(0, committed - (state.included_seats || 0)))

  const choosePlan = async (planKey: PlanKey) => {
    setBusy(true)
    try {
      const extra = neededExtraSeats(planKey, committed)
      const switchingActivePlan = state.status === 'active' && Boolean(state.plan_key)
      const result = switchingActivePlan
        ? await postBilling('/api/billing/plan', {
            plan: planKey,
            extraSeats: extra,
            expectedCurrentPlan: state.plan_key,
            requestId: newRequestId(),
          })
        : await postBilling('/api/billing/checkout', { plan: planKey, extraSeats: extra })
      const url = redirectUrl(result.body)
      if (url) {
        window.location.href = url
        return
      }
      if (!result.ok) {
        toast.error(String(result.body.error || "Billing isn't set up yet"))
        return
      }
      if (result.body.status === 'scheduled' || result.body.mode === 'scheduled') {
        const when = typeof result.body.effectiveAt === 'string'
          ? new Date(result.body.effectiveAt).toLocaleDateString()
          : 'renewal'
        toast.success(`Plan change scheduled for ${when}`)
      } else {
        toast.success('Plan updated')
      }
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const addExtraSeat = async () => {
    setBusy(true)
    try {
      const result = await postBilling('/api/billing/seats', {
        extraSeats: (state.extra_seats || 0) + 1,
        expectedCurrentExtraSeats: state.extra_seats || 0,
        requestId: newRequestId(),
      })
      const url = redirectUrl(result.body)
      if (url) {
        window.location.href = url
        return
      }
      if (!result.ok) {
        toast.error(String(result.body.error || 'Could not add seats'))
        return
      }
      toast.success(result.body.status === 'applied' ? 'Seat added' : 'Seat change scheduled')
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const removeUnused = async () => {
    const minExtra = Math.max(0, committed - (state.included_seats || 0))
    setBusy(true)
    try {
      const result = await postBilling('/api/billing/seats', {
        extraSeats: minExtra,
        expectedCurrentExtraSeats: state.extra_seats || 0,
        requestId: newRequestId(),
      })
      if (!result.ok) {
        toast.error(String(result.body.error || 'Could not remove seats'))
        return
      }
      toast.success(`Unused seats will drop on ${state.current_period_end ? new Date(state.current_period_end).toLocaleDateString() : 'renewal'}`)
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const undoPendingSeats = async () => {
    setBusy(true)
    try {
      const result = await postBilling('/api/billing/seats', {
        extraSeats: state.extra_seats || 0,
        expectedCurrentExtraSeats: state.extra_seats || 0,
        requestId: newRequestId(),
      })
      if (!result.ok) {
        toast.error(String(result.body.error || 'Could not undo the seat change'))
        return
      }
      toast.success('Pending billing change undone')
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const openPortal = async () => {
    setBusy(true)
    try {
      const result = await postBilling('/api/billing/portal')
      const url = redirectUrl(result.body)
      if (url) window.location.href = url
      else toast.error(String(result.body.error || 'Could not open billing portal'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {!configured ? <Notice>{"Billing isn't set up yet"}</Notice> : null}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">Current plan</h2>
              <Badge tone={state.access === 'read_only' ? 'danger' : state.status === 'active' ? 'success' : 'warning'}>
                {statusLabel(state)}
              </Badge>
            </div>
            {state.comped || state.status === 'comped' ? (
              <p className="mt-2 text-sm text-muted-foreground">Complimentary plan. No billing needed.</p>
            ) : (
              <>
                <p className="mt-2 text-sm">
                  {plan ? `${plan.name} · ${formatUsdFromCents(monthlyTotalCents(plan.key, state.extra_seats || 0))}/mo` : 'No paid plan yet'}
                </p>
                {state.status === 'trialing' && state.trial_ends_at ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Trial ends {new Date(state.trial_ends_at).toLocaleDateString()}
                  </p>
                ) : null}
                {state.current_period_end ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {state.cancel_at_period_end ? 'Cancels' : 'Renews'}{' '}
                    {new Date(state.current_period_end).toLocaleDateString()}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="text-base font-semibold">Seats</h2>
        <p className="mt-2 text-sm">
          Paid seats:{' '}
          {seatLimit == null
            ? `${committed} used (unlimited)`
            : `${committed} of ${seatLimit} used`}
          {state.paid_seats_reserved > 0 ? ` · ${state.paid_seats_reserved} pending invite` : ''}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Viewers: {state.viewers} (free, unlimited)
        </p>
        {state.extra_seats > 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">Extra seats purchased: {state.extra_seats}</p>
        ) : null}
        {state.pending_extra_seats != null || state.pending_plan_key ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-sm text-warning">
              {pendingChangeNotice(state.pending_plan_key, state.pending_extra_seats, state.plan_key)}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void undoPendingSeats()}
            >
              Undo
            </Button>
          </div>
        ) : null}
        {state.status === 'active' && configured && !state.comped ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => void addExtraSeat()}>
              Add extra seat (+{formatUsdFromCents(EXTRA_SEAT_PRICE_CENTS)}/mo)
            </Button>
            {unusedExtra > 0 ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void removeUnused()}>
                Remove unused seats ({unusedExtra})
              </Button>
            ) : null}
          </div>
        ) : null}
        {seatPreview ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Adding one seat: due today {formatUsdFromCents(seatPreview.dueTodayCents)}, then{' '}
            {formatUsdFromCents(seatPreview.newMonthlyCents)}/mo.
          </p>
        ) : null}
      </Card>

      {state.comped || state.status === 'comped' ? null : (
        <div className="grid gap-3 md:grid-cols-3">
          {PLANS.map((item) => {
            const extra = neededExtraSeats(item.key, committed)
            const total = monthlyTotalCents(item.key, extra)
            const current = state.plan_key === item.key
            const isBest = best.plan === item.key
            const preferredMatch = preferred === item.key
            return (
              <Card key={item.key} className={current || preferredMatch ? 'ring-1 ring-primary' : ''}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold">{item.name}</h3>
                  {isBest ? <Badge tone="success">Best value</Badge> : null}
                </div>
                <p className="mt-2 text-2xl font-semibold">{formatUsdFromCents(item.monthlyPriceCents)}<span className="text-sm font-normal text-muted-foreground">/mo</span></p>
                <p className="mt-1 text-sm text-muted-foreground">{item.includedSeats} paid users · +{formatUsdFromCents(EXTRA_SEAT_PRICE_CENTS)} per extra · Unlimited free viewers</p>
                {extra > 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    With your seats: {extra} extra → {formatUsdFromCents(total)}/mo
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">Fits your current paid seats</p>
                )}
                {state.status === 'trialing' ? (
                  <p className="mt-2 text-xs text-muted-foreground">Your free trial ends when you subscribe.</p>
                ) : null}
                <Button
                  type="button"
                  className="mt-4 w-full"
                  variant={current ? 'outline' : 'primary'}
                  disabled={busy || !configured || current}
                  onClick={() => void choosePlan(item.key)}
                >
                  {current ? 'Current plan' : state.status === 'active' ? `Switch to ${item.name}` : `Choose ${item.name}`}
                </Button>
              </Card>
            )
          })}
        </div>
      )}

      {configured && state.status !== 'comped' && !state.comped ? (
        <Card>
          <h2 className="text-base font-semibold">Manage billing</h2>
          <p className="mt-1 text-sm text-muted-foreground">Payment method, invoices, and cancellation.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void openPortal()}>
              Manage payment & invoices
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void openPortal()}>
              Billing history
            </Button>
          </div>
        </Card>
      ) : null}
    </div>
  )
}
