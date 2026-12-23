import { NextRequest, NextResponse } from 'next/server'
import { requireUserManager } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase-admin'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { sendInvitationEmail } from '@/lib/send-invitation'
import { isMissingRpc, isValidInvitationToken } from '@/lib/security'
import { billingErrorResponse } from '@/lib/billing/http'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const invitationToken = body?.invitationToken

    if (!isValidInvitationToken(typeof invitationToken === 'string' ? invitationToken : null)) {
      return NextResponse.json({ error: 'A valid invitation token is required' }, { status: 400 })
    }

    const auth = await requireUserManager()
    if (auth.response) return auth.response

    const admin = createAdminClient()
    const { data: invitation, error } = await admin
      .from('user_invitations')
      .select('id, email, invitation_token, tenant_id, status, expires_at')
      .eq('invitation_token', invitationToken)
      .eq('tenant_id', auth.user.tenant_id!)
      .eq('status', 'pending')
      .maybeSingle()

    if (error || !invitation) {
      return NextResponse.json({ error: 'Invitation not found' }, { status: 404 })
    }

    const supabase = await createServerSupabaseClient()
    const registered = await supabase.rpc('register_invitation_send', { p_invitation_id: invitation.id })
    if (registered.error) {
      if (isMissingRpc(registered.error)) {
        return NextResponse.json({ error: 'Invite sending is unavailable until the database update is applied.' }, { status: 503 })
      }
      const billing = billingErrorResponse(registered.error)
      if (billing) return billing
      const limited = /limit/i.test(registered.error.message)
      return NextResponse.json({ error: registered.error.message }, { status: limited ? 429 : 400 })
    }

    const sent = await sendInvitationEmail(admin, invitation, request)
    if (!sent.ok) {
      return NextResponse.json({ error: sent.error }, { status: 502 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Existing user invitation error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
