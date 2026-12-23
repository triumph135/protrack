import { NextResponse } from 'next/server'
import { appOrigin } from '@/lib/security'
import {
  billingUnavailableResponse,
  loadBillingState,
  requireBillingMaster,
} from '@/lib/billing/http'
import { billingConfigured } from '@/lib/billing/config'
import { getStripe } from '@/lib/billing/stripe'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  const auth = await requireBillingMaster()
  if (auth.response) return auth.response
  if (!billingConfigured()) return billingUnavailableResponse()

  const stripe = getStripe()
  if (!stripe) return billingUnavailableResponse()

  const { row, schemaPending } = await loadBillingState(auth.user.tenant_id!)
  if (schemaPending) {
    return NextResponse.json({ error: 'Database update pending', schemaPending: true }, { status: 503 })
  }

  const customerId = typeof row?.stripe_customer_id === 'string' ? row.stripe_customer_id : null
  if (!customerId) {
    return NextResponse.json({ error: 'No billing account yet' }, { status: 409 })
  }

  const configuration = process.env.BILLING_PORTAL_CONFIGURATION_ID?.trim()
  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${appOrigin(request)}/settings?tab=billing`,
    ...(configuration ? { configuration } : {}),
  })

  return NextResponse.json({ url: session.url })
}
