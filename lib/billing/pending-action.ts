export type PendingSeatActionKind =
  | 'email_invite'
  | 'link_invite'
  | 'role_change'
  | 'reactivate'

export interface PendingSeatAction {
  kind: PendingSeatActionKind
  payload: Record<string, unknown>
  returnTo: string
  createdAt: number
}

export const PENDING_SEAT_ACTION_KEY = 'protrack.pendingSeatAction'
export const PENDING_SEAT_ACTION_TTL_MS = 24 * 60 * 60 * 1000

export function savePendingSeatAction(action: Omit<PendingSeatAction, 'createdAt'> & { createdAt?: number }): void {
  if (typeof sessionStorage === 'undefined') return
  const value: PendingSeatAction = {
    ...action,
    createdAt: action.createdAt ?? Date.now(),
  }
  sessionStorage.setItem(PENDING_SEAT_ACTION_KEY, JSON.stringify(value))
}

export function loadPendingSeatAction(now = Date.now()): PendingSeatAction | null {
  if (typeof sessionStorage === 'undefined') return null
  const raw = sessionStorage.getItem(PENDING_SEAT_ACTION_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as PendingSeatAction
    if (!parsed || typeof parsed !== 'object') return null
    if (!parsed.kind || !parsed.payload || !parsed.returnTo || !parsed.createdAt) return null
    if (now - parsed.createdAt > PENDING_SEAT_ACTION_TTL_MS) {
      clearPendingSeatAction()
      return null
    }
    return parsed
  } catch {
    clearPendingSeatAction()
    return null
  }
}

export function clearPendingSeatAction(): void {
  if (typeof sessionStorage === 'undefined') return
  sessionStorage.removeItem(PENDING_SEAT_ACTION_KEY)
}

export const PREFERRED_PLAN_KEY = 'protrack.preferredPlan'

export function savePreferredPlan(plan: string): void {
  if (typeof sessionStorage === 'undefined') return
  sessionStorage.setItem(PREFERRED_PLAN_KEY, plan)
}

export function loadPreferredPlan(): string | null {
  if (typeof sessionStorage === 'undefined') return null
  return sessionStorage.getItem(PREFERRED_PLAN_KEY)
}
