'use client'

import { Suspense } from 'react'
import Logo from '@/components/ui/Logo'
import { PageHeader } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import BillingBanner from './BillingBanner'
import BillingSettings, { previewBillingState } from './BillingSettings'
import SeatUpgradeModal from './SeatUpgradeModal'

const trialState = previewBillingState({
  status: 'trialing',
  plan_key: null,
  access: 'full',
  trial_days_left: 11,
  trial_ends_at: '2027-01-03T00:00:00.000Z',
  paid_seats_used: 2,
  paid_seats_reserved: 0,
  viewers: 2,
  seat_limit: 10,
  extra_seats: 0,
  included_seats: 0,
})

const activeState = previewBillingState({
  status: 'active',
  plan_key: 'team',
  access: 'full',
  paid_seats_used: 5,
  paid_seats_reserved: 0,
  viewers: 3,
  seat_limit: 6,
  extra_seats: 1,
  included_seats: 5,
  current_period_end: '2027-01-12T00:00:00.000Z',
})

const unusedSeatsState = previewBillingState({
  status: 'active',
  plan_key: 'team',
  access: 'full',
  paid_seats_used: 3,
  paid_seats_reserved: 0,
  viewers: 1,
  seat_limit: 7,
  extra_seats: 2,
  included_seats: 5,
  current_period_end: '2027-01-12T00:00:00.000Z',
})

const compedState = previewBillingState({
  status: 'comped',
  plan_key: null,
  access: 'full',
  comped: true,
  paid_seats_used: 4,
  viewers: 1,
  seat_limit: null,
  enforcement_mode: 'on',
})

const readOnlyState = previewBillingState({
  status: 'trialing',
  access: 'read_only',
  reason: 'trial_expired',
  trial_days_left: 0,
  paid_seats_used: 2,
  viewers: 1,
  seat_limit: 0,
})

export function BillingPreview({ screen }: { screen: string }) {
  if (screen === 'Register trial') return <RegisterTrialPreview />
  if (screen === 'Trial banner') {
    return (
      <Frame>
        <BillingBanner state={previewBillingState({ ...trialState, trial_days_left: 11 })} isBillingManager />
        <PageHeader title="Acme Test Job" description="JOB-A-001 · Acme Customer" />
        <p className="text-sm text-muted-foreground">The trial banner stays slim while more than 3 days remain.</p>
      </Frame>
    )
  }
  if (screen === 'Read-only') {
    return (
      <Frame>
        <BillingBanner state={readOnlyState} isBillingManager />
        <PageHeader
          title="Costs"
          description="JOB-A-001 · All change orders"
          action={<Button type="button" disabled>Add cost</Button>}
        />
        <p className="text-sm text-muted-foreground">Your company is read-only. Your data is safe. Choose a plan to keep editing.</p>
        <p className="text-sm text-muted-foreground">Edits are paused while this company is read-only. Viewing, filtering, and running reports on screen still work.</p>
      </Frame>
    )
  }
  if (screen === 'Seats full modal') {
    return (
      <Frame>
        <TeamPreview used={6} limit={6} full />
        <SeatUpgradeModal
          open
          onOpenChange={() => undefined}
          isMaster
          status="active"
          currentPlan="team"
          currentExtra={1}
          seat={{ limit: 6, used: 5, reserved: 1, needed: 1 }}
          actionKind="email_invite"
        />
      </Frame>
    )
  }
  if (screen === 'Seats full modal trial') {
    return (
      <Frame>
        <TeamPreview used={10} limit={10} full />
        <SeatUpgradeModal
          open
          onOpenChange={() => undefined}
          isMaster
          status="trialing"
          trialCap
          currentPlan={null}
          seat={{ limit: 10, used: 10, reserved: 0, needed: 1 }}
          actionKind="email_invite"
        />
      </Frame>
    )
  }
  if (screen === 'Seats full non-master') {
    return (
      <Frame>
        <TeamPreview used={6} limit={6} full />
        <SeatUpgradeModal
          open
          onOpenChange={() => undefined}
          isMaster={false}
          companyName="Paid Team Co"
          currentPlan="team"
          seat={{ limit: 6, used: 6, reserved: 0, needed: 1 }}
          actionKind="email_invite"
        />
      </Frame>
    )
  }
  if (screen === 'Seat ready after checkout') {
    return (
      <Frame>
        <PageHeader title="Team" description="Paid seats: 5 of 6 used · 1 seat ready" />
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-accent px-3 py-2 text-sm text-accent-foreground">
          <span>Your seat is ready.</span>
          <Button type="button" size="sm">Send the invite now</Button>
        </div>
        <TeamPreview used={5} limit={6} />
      </Frame>
    )
  }

  const state =
    screen === 'Billing active' ? activeState
      : screen === 'Billing comped' ? compedState
        : screen === 'Remove unused seats' ? unusedSeatsState
          : trialState

  return (
    <Frame>
      <PageHeader title="Settings" description="Acme Test" />
      <div className="flex flex-wrap gap-2">
        {['Company', 'Cost categories', 'Labor', 'Project access', 'Billing'].map((label) => (
          <Button key={label} type="button" variant={label === 'Billing' ? 'primary' : 'outline'}>{label}</Button>
        ))}
      </div>
      <Suspense fallback={null}>
        <BillingSettings previewState={{ ...state, configured: true, is_billing_manager: true }} />
      </Suspense>
    </Frame>
  )
}

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="space-y-4">{children}</div>
}

function TeamPreview({ used, limit, full = false }: { used: number; limit: number; full?: boolean }) {
  return (
    <div className="space-y-3">
      <PageHeader
        title="Team"
        description={`Paid seats: ${used} of ${limit} used`}
        action={<Button type="button">Invite</Button>}
      />
      {full ? <p className="text-sm font-medium text-warning">Seats full</p> : null}
      <p className="text-sm text-muted-foreground">A pending invite reserves a paid seat until it is accepted, revoked, or expires.</p>
    </div>
  )
}

function RegisterTrialPreview() {
  return (
    <div className="flex min-h-[640px] items-center justify-center bg-background p-6">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center"><Logo size="lg" /></div>
        <h2 className="text-center text-3xl font-extrabold">Set up your ProTrack workspace</h2>
        <p className="text-center text-muted-foreground">Your 14-day free trial starts now. No credit card needed.</p>
        <div className="rounded-lg border border-border bg-card p-6">
          <label className="text-sm font-medium" htmlFor="preview-org">Organization Name</label>
          <input id="preview-org" className="mt-1 h-11 w-full rounded-lg border border-input px-3" defaultValue="Trial Co" />
          <Button className="mt-4 w-full" type="button">Create Workspace</Button>
        </div>
      </div>
    </div>
  )
}
