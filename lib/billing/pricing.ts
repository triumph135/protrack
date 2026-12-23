import {
  EXTRA_SEAT_PRICE_CENTS,
  PLANS,
  type Plan,
  type PlanKey,
  neededExtraSeats,
  planByKey,
} from './plans'

export function monthlyTotalCents(plan: PlanKey | Plan, extraSeats: number): number {
  const resolved = typeof plan === 'string' ? planByKey(plan) : plan
  if (!resolved) return 0
  return resolved.monthlyPriceCents + Math.max(0, extraSeats) * EXTRA_SEAT_PRICE_CENTS
}

export interface FitOption {
  plan: PlanKey
  extraSeats: number
  monthlyCents: number
}

/** Lowest monthly cost that fits paidSeatsNeeded. On ties, prefer the higher tier. */
export function cheapestWayToFit(paidSeatsNeeded: number): FitOption {
  const needed = Math.max(0, Math.floor(paidSeatsNeeded))
  let best: FitOption | null = null
  for (const plan of PLANS) {
    const extra = Math.max(0, needed - plan.includedSeats)
    const option: FitOption = {
      plan: plan.key,
      extraSeats: extra,
      monthlyCents: monthlyTotalCents(plan.key, extra),
    }
    if (
      !best ||
      option.monthlyCents < best.monthlyCents ||
      (option.monthlyCents === best.monthlyCents &&
        planIndex(option.plan) > planIndex(best.plan))
    ) {
      best = option
    }
  }
  return best ?? { plan: 'starter', extraSeats: needed, monthlyCents: monthlyTotalCents('starter', needed) }
}

export interface SeatIncreaseRecommendation {
  stay: { plan: PlanKey; extraSeats: number; monthlyCents: number }
  upgrade: { plan: PlanKey; extraSeats: number; monthlyCents: number } | null
  recommended: 'stay' | 'upgrade'
  monthlySavingsCents: number
}

export function recommendForSeatIncrease(
  currentPlan: PlanKey,
  currentExtra: number,
  seatsToAdd: number
): SeatIncreaseRecommendation {
  const add = Math.max(1, Math.floor(seatsToAdd))
  const current = planByKey(currentPlan)
  if (!current) {
    const fit = cheapestWayToFit(add)
    return {
      stay: { plan: fit.plan, extraSeats: fit.extraSeats, monthlyCents: fit.monthlyCents },
      upgrade: null,
      recommended: 'stay',
      monthlySavingsCents: 0,
    }
  }

  const stayExtra = currentExtra + add
  const stay = {
    plan: currentPlan,
    extraSeats: stayExtra,
    monthlyCents: monthlyTotalCents(currentPlan, stayExtra),
  }

  const currentIndex = planIndex(currentPlan)
  const committed = current.includedSeats + currentExtra + add
  let bestUpgrade: SeatIncreaseRecommendation['upgrade'] = null

  for (const plan of PLANS) {
    if (planIndex(plan.key) <= currentIndex) continue
    const extra = neededExtraSeats(plan.key, committed)
    const option = {
      plan: plan.key,
      extraSeats: extra,
      monthlyCents: monthlyTotalCents(plan.key, extra),
    }
    if (!bestUpgrade || option.monthlyCents < bestUpgrade.monthlyCents) {
      bestUpgrade = option
    }
  }

  if (!bestUpgrade || bestUpgrade.monthlyCents >= stay.monthlyCents) {
    return { stay, upgrade: bestUpgrade, recommended: 'stay', monthlySavingsCents: 0 }
  }

  return {
    stay,
    upgrade: bestUpgrade,
    recommended: 'upgrade',
    monthlySavingsCents: stay.monthlyCents - bestUpgrade.monthlyCents,
  }
}

/** How many extra seats make the next tier cheaper or equal. Null if already on Shop. */
export function nextTierBreakeven(plan: PlanKey): number | null {
  const current = planByKey(plan)
  const next = PLANS[planIndex(plan) + 1]
  if (!current || !next) return null

  for (let extra = 1; extra <= 100; extra += 1) {
    const stayCost = monthlyTotalCents(plan, extra)
    const upgradeExtra = Math.max(0, current.includedSeats + extra - next.includedSeats)
    const upgradeCost = monthlyTotalCents(next.key, upgradeExtra)
    if (upgradeCost <= stayCost) return extra
  }
  return null
}

function planIndex(key: PlanKey): number {
  return PLANS.findIndex((plan) => plan.key === key)
}

export function formatUsdFromCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100)
}
