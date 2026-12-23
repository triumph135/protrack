'use client'

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Sheet } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/feedback'
import { EXTRA_SEAT_PRICE_CENTS, planByKey, type PlanKey } from '@/lib/billing/plans'
import { formatUsdFromCents, recommendForSeatIncrease } from '@/lib/billing/pricing'
import { savePendingSeatAction, type PendingSeatActionKind } from '@/lib/billing/pending-action'
import type { SeatDetail } from '@/lib/billing/errors'
import { newRequestId, postBilling, previewPlan, previewSeats, redirectUrl, type SeatPreviewResponse } from './client'

export interface SeatUpgradeModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isMaster: boolean
  companyName?: string
  status?: string | null
  trialCap?: boolean
  currentPlan?: PlanKey | string | null
  currentExtra?: number
  seat?: SeatDetail | null
  actionKind?: PendingSeatActionKind
  pending?: {
    kind: PendingSeatActionKind
    payload: Record<string, unknown>
    returnTo?: string
  }
  onApplied?: () => void | Promise<void>
  onInviteViewer?: () => void | Promise<void>
}

export default function SeatUpgradeModal({
  open,
  onOpenChange,
  isMaster,
  companyName = 'your company',
  status,
  trialCap = false,
  currentPlan,
  currentExtra = 0,
  seat,
  actionKind,
  pending,
  onApplied,
  onInviteViewer,
}: SeatUpgradeModalProps) {
  const [seatPreview, setSeatPreview] = useState<SeatPreviewResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const planKey = (currentPlan && planByKey(currentPlan)?.key) || 'starter'
  const needed = seat?.needed || 1
  const isInvite = (actionKind || pending?.kind || '').includes('invite')
  const isTrialFull = trialCap || status === 'trialing'

  const recommendation = useMemo(
    () => recommendForSeatIncrease(planKey, currentExtra, needed),
    [planKey, currentExtra, needed]
  )

  useEffect(() => {
    if (!open || !isMaster || isTrialFull) return
    void previewSeats(needed).then((result) => setSeatPreview(result))
    if (recommendation.upgrade) {
      void previewPlan(recommendation.upgrade.plan, recommendation.upgrade.extraSeats)
    }
  }, [open, isMaster, isTrialFull, needed, recommendation.upgrade])

  const persistDraft = () => {
    if (!pending) return
    savePendingSeatAction({
      kind: pending.kind,
      payload: pending.payload,
      returnTo: pending.returnTo || '/team?seatAdded=1',
    })
  }

  const countLine = seat
    ? `${seat.used} of ${seat.limit} paid seats used${seat.reserved > 0 ? `: ${seat.used} active, ${seat.reserved} pending invite${seat.reserved === 1 ? '' : 's'}` : ''}.`
    : 'All paid seats are in use.'

  const addSeat = async () => {
    if (!isMaster) return
    persistDraft()
    setBusy(true)
    try {
      const target = currentExtra + needed
      const result = await postBilling('/api/billing/seats', {
        extraSeats: target,
        expectedCurrentExtraSeats: currentExtra,
        requestId: newRequestId(),
      })
      if (result.body.status === 'requires_action') {
        const url = redirectUrl(result.body)
        if (url) {
          window.location.href = url
          return
        }
      }
      if (!result.ok) {
        toast.error(String(result.body.error || 'Could not add seats'))
        return
      }
      if (result.body.status === 'applied') {
        toast.success('Seat added')
        onOpenChange(false)
        await onApplied?.()
        return
      }
      toast.success('Seat change scheduled')
      onOpenChange(false)
    } finally {
      setBusy(false)
    }
  }

  const upgradePlan = async () => {
    if (!recommendation.upgrade) return
    persistDraft()
    setBusy(true)
    try {
      const result = await postBilling('/api/billing/plan', {
        plan: recommendation.upgrade.plan,
        extraSeats: recommendation.upgrade.extraSeats,
        expectedCurrentPlan: planKey,
        requestId: newRequestId(),
      })
      const url = redirectUrl(result.body)
      if (url) {
        window.location.href = url
        return
      }
      if (!result.ok) {
        toast.error(String(result.body.error || 'Could not upgrade'))
        return
      }
      toast.success('Plan updated')
      onOpenChange(false)
      await onApplied?.()
    } finally {
      setBusy(false)
    }
  }

  const choosePlan = async () => {
    persistDraft()
    setBusy(true)
    try {
      const plan = recommendation.upgrade?.plan || recommendation.stay.plan
      const extraSeats = recommendation.upgrade?.extraSeats ?? recommendation.stay.extraSeats
      const result = await postBilling('/api/billing/checkout', { plan, extraSeats })
      const url = redirectUrl(result.body)
      if (url) {
        window.location.href = url
        return
      }
      if (!result.ok) {
        toast.error(String(result.body.error || "Billing isn't set up yet"))
        return
      }
      toast.success('Plan updated')
      onOpenChange(false)
      await onApplied?.()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={isTrialFull ? 'Trial seats are full' : 'All paid seats are in use'}
      description={
        isMaster
          ? `${countLine}${seat && seat.reserved > 0 ? ' Revoking a pending invite on the Team page frees its seat.' : ''}`
          : `All paid seats are in use${seat ? ` (${seat.used} of ${seat.limit})` : ''}. Ask a Master at ${companyName} to add seats or upgrade the plan.`
      }
    >
      <div className="space-y-3">
        {!isMaster ? (
          <>
            {isInvite && onInviteViewer ? (
              <Button type="button" className="w-full" onClick={() => void onInviteViewer()}>
                Invite as Viewer instead
              </Button>
            ) : null}
            <Button type="button" variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          </>
        ) : isTrialFull ? (
          <>
            <p className="text-sm text-muted-foreground">
              Trials include up to 10 paid users. Choose a plan to add more. Your free trial ends when you subscribe.
            </p>
            <Button type="button" className="w-full" disabled={busy} onClick={() => void choosePlan()}>
              Choose a plan
            </Button>
            {isInvite && onInviteViewer ? (
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void onInviteViewer()}>
                Invite as Viewer
              </Button>
            ) : null}
            <Button type="button" variant="ghost" className="w-full" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            {recommendation.recommended === 'upgrade' && recommendation.upgrade ? (
              <div className="rounded-lg border border-border p-3">
                <div className="mb-2 flex items-center gap-2">
                  <Badge tone="success">Best value</Badge>
                  <span className="text-sm font-medium">
                    Switch to {planByKey(recommendation.upgrade.plan)?.name}:{' '}
                    {formatUsdFromCents(recommendation.upgrade.monthlyCents)}/mo
                  </span>
                </div>
                <p className="mb-3 text-xs text-muted-foreground">
                  Saves {formatUsdFromCents(recommendation.monthlySavingsCents)}/mo versus adding seats on{' '}
                  {planByKey(planKey)?.name}.
                </p>
                <Button type="button" className="w-full" disabled={busy} onClick={() => void upgradePlan()}>
                  Upgrade plan
                </Button>
              </div>
            ) : null}

            <div className="rounded-lg border border-border p-3">
              <p className="text-sm font-medium">
                Add {needed} seat{needed === 1 ? '' : 's'}: +{formatUsdFromCents(EXTRA_SEAT_PRICE_CENTS * needed)}/mo
              </p>
              {seatPreview ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Due today {formatUsdFromCents(seatPreview.dueTodayCents)}. New monthly total{' '}
                  {formatUsdFromCents(seatPreview.newMonthlyCents)}.
                </p>
              ) : null}
              <Button type="button" className="mt-3 w-full" disabled={busy} onClick={() => void addSeat()}>
                {isInvite ? 'Add seat and send invite' : 'Add seat and change role'}
              </Button>
            </div>

            {recommendation.recommended !== 'upgrade' && recommendation.upgrade ? (
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void upgradePlan()}>
                Switch to {planByKey(recommendation.upgrade.plan)?.name} ({formatUsdFromCents(recommendation.upgrade.monthlyCents)}/mo)
              </Button>
            ) : null}

            {isInvite && onInviteViewer ? (
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void onInviteViewer()}>
                Invite as free Viewer
              </Button>
            ) : null}

            <Button type="button" variant="ghost" className="w-full" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          </>
        )}
      </div>
    </Sheet>
  )
}
