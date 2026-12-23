'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { useBilling } from '@/contexts/BillingContext'
import { trialBannerText, type BillingState } from '@/lib/billing/access'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/cn'

const DISMISS_KEY = 'protrack.billingBanner.dismissed'

export interface BillingBannerProps {
  state?: BillingState & { is_billing_manager?: boolean }
  isBillingManager?: boolean
}

function bannerKind(state: BillingState): 'trial-slim' | 'trial-strong' | 'read-only' | 'past-due' | null {
  if (state.comped || state.enforcement_mode !== 'on') return null
  if (state.access === 'read_only') return 'read-only'
  if (state.status === 'past_due' || state.access === 'grace' || state.reason === 'past_due') return 'past-due'
  if (state.status === 'trialing' && (state.trial_days_left ?? 0) > 0) {
    return (state.trial_days_left ?? 0) <= 3 ? 'trial-strong' : 'trial-slim'
  }
  return null
}

export default function BillingBanner({ state: previewState, isBillingManager: previewManager }: BillingBannerProps) {
  const billing = useBilling()
  const state = previewState ?? billing.state
  const isMaster = previewManager ?? previewState?.is_billing_manager ?? billing.isBillingManager
  const kind = bannerKind(state)
  const blocking = kind === 'read-only'
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (blocking || !kind) return
    try {
      setDismissed(sessionStorage.getItem(DISMISS_KEY) === kind)
    } catch {
      setDismissed(false)
    }
  }, [blocking, kind])

  const copy = useMemo(() => {
    if (!kind) return null
    if (kind === 'read-only') {
      return trialBannerText(0, isMaster) || (isMaster
        ? 'Your company is read-only. Your data is safe. Choose a plan to keep editing.'
        : 'Your company is read-only. Your data is safe. Ask a Master to choose a plan.')
    }
    if (kind === 'past-due') {
      return 'Your last payment failed. Update your card to avoid read-only mode.'
    }
    return trialBannerText(state.trial_days_left, isMaster)
  }, [kind, isMaster, state.trial_days_left])

  if (!kind || !copy) return null
  if (kind === 'past-due' && !isMaster) return null
  if (dismissed && !blocking) return null

  const strong = kind === 'trial-strong' || kind === 'read-only' || kind === 'past-due'

  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm',
        kind === 'trial-slim' && 'border-border bg-accent text-accent-foreground',
        kind === 'trial-strong' && 'border-warning/40 bg-warning/15 text-warning',
        kind === 'past-due' && 'border-warning/40 bg-warning/15 text-warning',
        kind === 'read-only' && 'border-destructive/40 bg-destructive/15 text-destructive',
        strong && 'py-3 font-medium',
      )}
    >
      <p className="min-w-0 flex-1">{copy}</p>
      {isMaster ? (
        <Button asChild size="sm" variant={kind === 'read-only' ? 'primary' : 'outline'}>
          <Link href="/settings?tab=billing">
            {kind === 'past-due' ? 'Manage billing' : 'Choose a plan'}
          </Link>
        </Button>
      ) : null}
      {blocking ? null : (
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-muted"
          aria-label="Dismiss billing notice"
          onClick={() => {
            setDismissed(true)
            try {
              sessionStorage.setItem(DISMISS_KEY, kind)
            } catch {
              // Session storage is optional.
            }
          }}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
