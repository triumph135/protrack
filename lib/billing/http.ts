import { NextResponse } from 'next/server'
import { getApiUser } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase-admin'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { isMissingRelation, isMissingRpc, isSchemaPending } from '@/lib/security'
import { billingConfigured, billingNotConfiguredMessage } from './config'
import { emptyBillingState, type BillingState } from './access'
import { parseBillingError, billingHttpStatus, type ParsedBillingError } from './errors'
import type { User } from '@/types/app.types'

export async function requireSignedInTenant(): Promise<
  { user: User; response: null } | { user: null; response: NextResponse }
> {
  const user = await getApiUser()
  if (!user) {
    return { user: null, response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) }
  }
  if (!user.tenant_id) {
    return { user: null, response: NextResponse.json({ error: 'Organization setup is required' }, { status: 403 }) }
  }
  return { user, response: null }
}

export async function requireBillingMaster(): Promise<
  { user: User; response: null } | { user: null; response: NextResponse }
> {
  const auth = await requireSignedInTenant()
  if (auth.response) return auth
  if (auth.user.role !== 'master' || auth.user.is_active === false) {
    return {
      user: null,
      response: NextResponse.json({ error: 'Only an active Master can manage billing' }, { status: 403 }),
    }
  }
  return auth
}

export function billingUnavailableResponse(): NextResponse {
  return NextResponse.json({ error: billingNotConfiguredMessage() }, { status: 503 })
}

export async function loadBillingState(tenantId: string): Promise<{
  state: BillingState
  schemaPending: boolean
  row: Record<string, unknown> | null
}> {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.rpc('billing_access_state', { p_tenant: tenantId })
    if (error) {
      if (isSchemaPending(error) || isMissingRelation(error) || isMissingRpc(error)) {
        return { state: emptyBillingState({ schemaPending: true }), schemaPending: true, row: null }
      }
      throw error
    }
    const state = { ...(data as BillingState), schemaPending: false }
    const { data: row } = await admin
      .from('tenant_billing')
      .select('*')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    return { state, schemaPending: false, row: (row as Record<string, unknown> | null) ?? null }
  } catch (error) {
    if (isSchemaPending(error as { code?: string; message?: string })) {
      return { state: emptyBillingState({ schemaPending: true }), schemaPending: true, row: null }
    }
    throw error
  }
}

export async function loadMyBillingState(): Promise<{
  state: BillingState
  schemaPending: boolean
  configured: boolean
}> {
  const configured = billingConfigured()
  try {
    const supabase = await createServerSupabaseClient()
    const { data, error } = await supabase.rpc('billing_my_state')
    if (error) {
      if (isSchemaPending(error) || isMissingRelation(error) || isMissingRpc(error)) {
        return {
          state: emptyBillingState({ schemaPending: true, configured }),
          schemaPending: true,
          configured,
        }
      }
      throw error
    }
    return {
      state: { ...(data as BillingState), schemaPending: false, configured },
      schemaPending: false,
      configured,
    }
  } catch (error) {
    if (isSchemaPending(error as { code?: string; message?: string })) {
      return {
        state: emptyBillingState({ schemaPending: true, configured }),
        schemaPending: true,
        configured,
      }
    }
    throw error
  }
}

export function billingErrorResponse(error: {
  code?: string
  message?: string
  details?: string
  hint?: string
}): NextResponse | null {
  const parsed = parseBillingError(error)
  if (!parsed) return null
  return billingErrorJson(parsed)
}

export function billingErrorJson(parsed: ParsedBillingError): NextResponse {
  return NextResponse.json(
    {
      error: parsed.message,
      code: parsed.code,
      seat: parsed.seat,
    },
    { status: billingHttpStatus(parsed.code) }
  )
}

export async function ensureStripeCustomer(params: {
  tenantId: string
  tenantName: string
  tenantEmail: string | null
  masterEmail: string | null
  existingCustomerId: string | null
}): Promise<string> {
  const stripe = (await import('./stripe')).getStripe()
  if (!stripe) throw new Error(billingNotConfiguredMessage())

  if (params.existingCustomerId) return params.existingCustomerId

  const customer = await stripe.customers.create(
    {
      name: params.tenantName,
      email: params.tenantEmail || params.masterEmail || undefined,
      metadata: { tenant_id: params.tenantId },
    },
    { idempotencyKey: `customer_${params.tenantId}`.slice(0, 255) }
  )

  const admin = createAdminClient()
  const { data: current } = await admin
    .from('tenant_billing')
    .select('stripe_customer_id')
    .eq('tenant_id', params.tenantId)
    .maybeSingle()
  if (typeof current?.stripe_customer_id === 'string' && current.stripe_customer_id) {
    return current.stripe_customer_id
  }

  await admin
    .from('tenant_billing')
    .update({ stripe_customer_id: customer.id })
    .eq('tenant_id', params.tenantId)
    .is('stripe_customer_id', null)

  const { data: stored } = await admin
    .from('tenant_billing')
    .select('stripe_customer_id')
    .eq('tenant_id', params.tenantId)
    .maybeSingle()
  return typeof stored?.stripe_customer_id === 'string' && stored.stripe_customer_id
    ? stored.stripe_customer_id
    : customer.id
}
