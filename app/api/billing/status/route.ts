import { NextResponse } from 'next/server'
import { loadMyBillingState, requireSignedInTenant } from '@/lib/billing/http'

export const runtime = 'nodejs'

export async function GET() {
  const auth = await requireSignedInTenant()
  if (auth.response) return auth.response

  try {
    const { state, schemaPending, configured } = await loadMyBillingState()
    return NextResponse.json({
      ...state,
      configured,
      schemaPending,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load billing status'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
