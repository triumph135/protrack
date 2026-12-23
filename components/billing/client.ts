import type { PlanKey } from '@/lib/billing/plans'
import type { SeatIncreaseRecommendation } from '@/lib/billing/pricing'

export interface SeatPreviewResponse {
  dueTodayCents: number
  currency: string
  newMonthlyCents: number
  nextRenewalAt: string | null
  prorationDate: string | null
  extraSeats: number
}

export interface PlanPreviewResponse {
  plan: PlanKey
  extraSeats: number
  dueTodayCents: number
  newMonthlyCents: number
  nextRenewalAt: string | null
  recommendation?: SeatIncreaseRecommendation
}

export function redirectUrl(body: Record<string, unknown>): string | null {
  const url = body.url || body.checkoutUrl || body.portalUrl || body.hostedInvoiceUrl
  return typeof url === 'string' && url ? url : null
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>
  } catch {
    return {}
  }
}

export async function postBilling(path: string, body: Record<string, unknown> = {}): Promise<{
  ok: boolean
  status: number
  body: Record<string, unknown>
}> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { ok: response.ok, status: response.status, body: await readJson(response) }
}

export async function previewSeats(addSeats = 1): Promise<SeatPreviewResponse | null> {
  const result = await postBilling('/api/billing/seats/preview', { addSeats })
  if (!result.ok) return null
  return result.body as unknown as SeatPreviewResponse
}

export async function previewPlan(plan: PlanKey, extraSeats?: number): Promise<PlanPreviewResponse | null> {
  const result = await postBilling('/api/billing/plan/preview', { plan, extraSeats })
  if (!result.ok) return null
  return result.body as unknown as PlanPreviewResponse
}

export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}
